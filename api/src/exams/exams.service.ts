import { Injectable } from '@nestjs/common'
import { audit } from '../audit/audit.service.js'
import type { SchoolCtx } from '../common/context.js'
import { Db, type Row, type Tx } from '../common/db.js'
import { AppError, notFound } from '../common/errors.js'
import { notify, unnotify } from '../diary/notifications.js'
import { FeesRepository } from '../fees/fees.repository.js'
import { SettingsService } from '../settings/settings.service.js'
import { StudentsRepository } from '../students/students.repository.js'
import { ExamsRepository, type MarkInput } from './exams.repository.js'
import { RULE_KEYS, rulesOf } from '../settings/registry.js'
import { type Band, gradeOf, judge, line, type Mark, ranks, type Scored, yearPercent } from './marks.js'

// The first rounding removes the tiny errors of computer sums, so 28.75 becomes 28.8.
const one = (n: number) => String(Math.round(Number((n * 10).toFixed(6))) / 10)

@Injectable()
export class ExamsService {
  constructor(
    private db: Db,
    private repo: ExamsRepository,
    private settings: SettingsService,
    private students: StudentsRepository,
    private fees: FeesRepository,
  ) {}
  private ownOnly = (ctx: SchoolCtx) => (ctx.access.exams === 'own' ? ctx.staffId : null)

  list(ctx: SchoolCtx) {
    return this.db.tx(ctx, async (q) => {
      const s = await this.settings.values(q)
      return { exams: await this.repo.exams(q, this.ownOnly(ctx)), theoryMax: s.theoryMax, internalMax: s.internalMax }
    })
  }
  get(ctx: SchoolCtx, id: string) {
    return this.db.tx(ctx, async (q) => {
      const x = await this.find(q, id)
      const papers = await this.repo.papers(q, { examId: id }, this.ownOnly(ctx))
      if (!papers.length && this.ownOnly(ctx)) throw notFound('exam')
      return { ...x, papers: papers.map((p) => ({ ...p, can_enter: this.canEnter(ctx, p) })) }
    })
  }
  private async find(q: Tx, id: string) {
    const x = await this.repo.exam(q, id)
    if (!x) throw notFound('exam')
    return x
  }
  private async checkWeight(q: Tx, yearId: string, examId: string | null, weight: number, batchIds: string[]) {
    const others = await this.repo.otherWeights(q, yearId, examId, batchIds)
    if (others + weight > 100) throw new AppError(400, 'WEIGHTS', `Other exams already make up ${others}% of the year in one of these sections.`, { weight: `Enter ${100 - others} or less.` })
  }
  private async openYear(q: Tx, batchIds: string[]) {
    const years = await this.repo.years(q, batchIds)
    if (years.length !== new Set(batchIds).size) throw notFound('section')
    if (new Set(years.map((y) => y.year_id)).size > 1) throw new AppError(400, 'INVALID_INPUT', 'Choose sections of the same year.')
    if (years[0]!.status === 'passed') throw new AppError(409, 'BATCH_CLOSED', 'This year is over, so its exams cannot be changed.')
    return years[0]!.year_id as string
  }
  add(ctx: SchoolCtx, b: { name: string; weight: number; batchIds: string[]; theoryMax: number; internalMax: number }) {
    return this.db.tx(ctx, async (q) => {
      const yearId = await this.openYear(q, b.batchIds)
      await this.checkWeight(q, yearId, null, b.weight, b.batchIds)
      const id = await this.repo.add(q, ctx.schoolId, yearId, b.name, b.weight)
      const papers = await this.repo.addPapers(q, ctx.schoolId, id, b.batchIds, b.theoryMax, b.internalMax)
      await audit(q, ctx, 'added', 'exam', id, null, { name: b.name, shareOfYear: `${b.weight}%`, sections: b.batchIds.length, papers: papers.length, theory: b.theoryMax, internal: b.internalMax })
      return { id }
    })
  }
  update(ctx: SchoolCtx, id: string, b: { name: string; weight: number }) {
    return this.db.tx(ctx, async (q) => {
      const x = await this.find(q, id)
      if (x.status === 'passed') throw new AppError(409, 'BATCH_CLOSED', 'This year is over, so its exams cannot be changed.')
      await this.checkWeight(q, x.year_id, id, b.weight, (await this.repo.papers(q, { examId: id }, null)).map((p) => p.batch_id))
      await this.repo.update(q, id, b.name, b.weight)
      await audit(q, ctx, 'changed', 'exam', id, { name: x.name, shareOfYear: `${x.weight}%` }, { name: b.name, shareOfYear: `${b.weight}%` })
    })
  }
  remove(ctx: SchoolCtx, id: string) {
    return this.db.tx(ctx, async (q) => {
      const x = await this.find(q, id)
      try {
        await this.repo.removeDrafts(q, id)
        await this.repo.remove(q, id)
      } catch (e) {
        if ((e as { code?: string }).code !== '23503') throw e
        throw new AppError(409, 'IN_USE', 'Marks or remarks are already entered, so this exam cannot be removed.')
      }
      await audit(q, ctx, 'removed', 'exam', id, { name: x.name }, null)
    })
  }
  /** Adds sections, or subjects a section gained since. */
  addSections(ctx: SchoolCtx, id: string, batchIds: string[], theoryMax: number, internalMax: number) {
    return this.db.tx(ctx, async (q) => {
      const x = await this.find(q, id)
      if ((await this.openYear(q, batchIds)) !== x.year_id) throw new AppError(400, 'INVALID_INPUT', `Choose sections of ${x.year}.`)
      await this.checkWeight(q, x.year_id, id, x.weight, batchIds)
      const papers = await this.repo.addPapers(q, ctx.schoolId, id, batchIds, theoryMax, internalMax)
      await audit(q, ctx, 'added papers to', 'exam', id, null, { name: x.name, papers: papers.length })
      return { added: papers.length }
    })
  }

  private canRemark = (ctx: SchoolCtx, b: Row) => ctx.access.exams === 'edit' || (ctx.owns.includes('exams') && b.class_teacher_id === ctx.staffId)
  private canEnter = (ctx: SchoolCtx, p: Row) => !p.is_published && p.status !== 'passed' && (ctx.access.exams === 'edit' || (ctx.owns.includes('exams') && p.teacher_id === ctx.staffId))
  private async paper(q: Tx, ctx: SchoolCtx, id: string) {
    const [p] = await this.repo.papers(q, { paperId: id }, this.ownOnly(ctx))
    if (!p) throw notFound('paper')
    return p
  }
  private checkOpen(p: Row) {
    if (p.status === 'passed') throw new AppError(409, 'BATCH_CLOSED', 'This year is over, so its marks cannot be changed.')
    if (p.is_published) throw new AppError(409, 'PUBLISHED', `The report cards of ${p.section} are published. The head must take them back before marks can change.`)
  }
  updatePaper(ctx: SchoolCtx, id: string, theoryMax: number, internalMax: number) {
    return this.db.tx(ctx, async (q) => {
      await this.repo.lockPaper(q, id)
      const p = await this.paper(q, ctx, id)
      this.checkOpen(p)
      const top = (await this.repo.highest(q, id))!
      if (top.theory > theoryMax || top.internal > internalMax) throw new AppError(409, 'MARKS_ABOVE', 'Some marks already entered are higher than this.')
      await this.repo.updatePaper(q, id, theoryMax, internalMax)
      await audit(q, ctx, 'changed', 'exam paper', id, { exam: p.exam, section: p.section, subject: p.subject, theory: p.theory_max, internal: p.internal_max }, { theory: theoryMax, internal: internalMax })
    })
  }
  removePaper(ctx: SchoolCtx, id: string) {
    return this.db.tx(ctx, async (q) => {
      const p = await this.paper(q, ctx, id)
      if (p.entered) throw new AppError(409, 'IN_USE', 'Marks are already entered for this paper.')
      this.checkOpen(p)
      await this.repo.removePaper(q, id)
      await audit(q, ctx, 'removed', 'exam paper', id, { exam: p.exam, section: p.section, subject: p.subject }, null)
    })
  }
  marks(ctx: SchoolCtx, id: string) {
    return this.db.tx(ctx, async (q) => {
      const p = await this.paper(q, ctx, id)
      const list = await this.repo.marks(q, id)
      // Someone who joined after the cards were published can still get marks.
      return { ...p, can_enter: this.canEnter(ctx, { ...p, is_published: p.is_published && list.every((s) => s.locked) }), list }
    })
  }
  saveMarks(ctx: SchoolCtx, id: string, list: MarkInput[], clear: string[]) {
    return this.db.tx(ctx, async (q) => {
      await this.repo.lockPaper(q, id)
      const p = await this.paper(q, ctx, id)
      if (ctx.access.exams !== 'edit' && !(ctx.owns.includes('exams') && p.teacher_id === ctx.staffId)) throw new AppError(403, 'NOT_ALLOWED', 'Only the teacher of this subject can enter its marks.')
      const old = await this.repo.marks(q, id)
      this.checkOpen({ ...p, is_published: p.is_published && old.every((s) => s.locked) })
      // Two students can have the same name, and the audit log must tell them apart.
      const names = new Map(old.map((s) => [s.id as string, (old.some((o) => o.id !== s.id && o.name === s.name) ? `${s.name} (${s.admission_no})` : s.name) as string]))
      const touched = [...list.map((m) => m.studentId), ...clear]
      if (touched.some((s) => !names.has(s)) || new Set(touched).size < touched.length) throw new AppError(409, 'LIST_CHANGED', 'The student list has changed. Refresh the page.')
      const locked = old.find((s) => s.locked && touched.includes(s.id))
      if (locked) throw new AppError(409, 'PUBLISHED', `The report card of ${locked.name} is published. The head must take it back before the marks can change.`)
      const fields: Record<string, string> = {}
      for (const m of list) if (m.status === 'present' && (m.theory > p.theory_max || m.internal > p.internal_max)) fields[m.studentId] = `The highest is ${m.theory > p.theory_max ? p.theory_max : p.internal_max}.`
      if (Object.keys(fields).length) throw new AppError(400, 'INVALID_INPUT', 'Some marks are too high.', fields)
      const clean = list.map((m) => (m.status === 'present' ? m : { ...m, theory: 0, internal: 0 }))
      await this.repo.saveMarks(q, ctx.schoolId, id, clean, clear)
      const show = (m?: { status?: string | null; theory: number; internal: number }) => (!m?.status ? 'none' : m.status === 'present' ? `${m.theory}+${m.internal}` : m.status)
      const before = new Map(old.map((s) => [s.id as string, show(s as any)]))
      const changed = [...names].filter(([s]) => touched.includes(s) && before.get(s) !== show(clean.find((m) => m.studentId === s)))
      const say = (get: (s: string) => string) => Object.fromEntries(changed.map(([s, n]) => [n, get(s)]))
      if (changed.length) await audit(q, ctx, 'entered', 'marks', id, say((s) => before.get(s)!), { exam: p.exam, section: p.section, subject: p.subject, ...say((s) => show(clean.find((m) => m.studentId === s))) })
    })
  }

  /** The class teacher sees and remarks on their own section. Everyone else needs wider access. */
  private async section(q: Tx, ctx: SchoolCtx, id: string) {
    const b = await this.repo.batch(q, id)
    if (!b || (ctx.access.exams === 'own' && b.class_teacher_id !== ctx.staffId)) throw notFound('section')
    return b
  }

  /** Works out every card of a section from the marks. `missing` lists what still has to be entered. */
  private async work(q: Tx, b: Row, examId: string | null) {
    const papers = await this.repo.batchPapers(q, b.id, examId)
    const exams = [...new Map(papers.map((p) => [p.exam_id as string, { id: p.exam_id as string, name: p.exam as string, weight: p.weight as number }])).values()]
    if (!papers.length) throw new AppError(409, 'NO_PAPERS', examId ? 'This section has no papers in this exam.' : 'This section has no exams that count for the year.')
    const weight = exams.reduce((n, x) => n + x.weight, 0)
    if (!examId && weight !== 100) throw new AppError(409, 'WEIGHTS', `The exams of ${b.section} make up ${weight}% of the year. Change their shares to add up to 100% first.`)
    const s = await this.settings.values(q)
    const rules = rulesOf(b.template_key)
    const keys = RULE_KEYS[rules]
    const [grades, pass, five, shows] = [s[keys.grades] as Band[], (b.pass_percent ?? s[keys.pass]) as number, 'need' in keys && s[keys.need] === 'five', s.reportShows as string[]]
    const members = await this.repo.members(q, b.id)
    const ids = members.map((m) => m.id as string)
    const marks = new Map((await this.repo.marksOf(q, ids, exams.map((x) => x.id), b.id)).map((m) => [`${m.student_id}/${m.exam_id}/${m.subject_id}`, m]))
    const today = await this.repo.today(q)
    const attendance = new Map((await this.repo.attendance(q, ids, b.starts_on, today < b.ends_on ? today : b.ends_on)).map((a) => [a.student_id, a]))
    const cards = new Map((await this.repo.cards(q, ids, b.year_id, examId)).map((c) => [c.student_id as string, c]))
    const school = await this.fees.school(q)
    const subjects = [...new Map(papers.map((p) => [p.subject_id as string, p])).values()]

    const columns = examId ? ['Theory', 'Internal', 'Total'] : exams.map((x) => `${x.name} (${x.weight}%)`)

    const rows = members.map((m) => {
      const missing: string[] = []
      const lines = subjects.filter((j) => !j.is_elective || m.electives.includes(j.subject_id)).flatMap((j) => {
        const parts = papers.filter((p) => p.subject_id === j.subject_id).flatMap((p) => {
          const k = marks.get(`${m.id}/${p.exam_id}/${p.subject_id}`)
          if (!k) { missing.push(examId ? p.subject : `${p.subject} (${p.exam})`); return [] }
          // The highest marks come from the paper that was sat, which may have been in an earlier section.
          const l = line({ subjectId: p.subject_id, examId: p.exam_id, theoryMax: k.theory_max, internalMax: k.internal_max }, k as Mark)
          return [{ p, k, l }]
        })
        const counted = parts.flatMap(({ p, l }) => (l ? [{ weight: p.weight as number, percent: l.percent }] : []))
        const percent = examId ? (parts[0]?.l?.percent ?? null) : yearPercent(counted)
        const cell = (part?: (typeof parts)[number]) => (!part ? '' : !part.l ? 'Excused' : part.l.absent ? 'Absent' : null)
        const cells = examId
          ? [cell(parts[0]) ?? `${parts[0]!.k.theory}/${parts[0]!.k.theory_max}`, cell(parts[0]) === null ? (parts[0]!.k.internal_max ? `${parts[0]!.k.internal}/${parts[0]!.k.internal_max}` : '') : '', cell(parts[0]) === null ? `${parts[0]!.l!.total}/${parts[0]!.l!.max}` : '']
          : exams.map((x) => { const part = parts.find((y) => y.p.exam_id === x.id); return cell(part) ?? `${one(part!.l!.percent)}%` })
        // One side of the paper over the exam or the year, for boards where it must be passed by itself.
        const side = (half: 'theory' | 'internal') => {
          const has = parts.filter(({ k, l }) => l && k[`${half}_max`] > 0)
          return has.length ? yearPercent(has.map(({ p, k, l }) => ({ weight: examId ? 1 : (p.weight as number), percent: l!.absent ? 0 : (k[half] / k[`${half}_max`]) * 100 }))) : null
        }
        const scored: Scored | null = percent === null ? null : {
          name: j.subject, percent, theory: side('theory'), internal: side('internal'), total: examId ? parts[0]!.l!.total : percent, max: examId ? parts[0]!.l!.max : 100, own: j.pass_percent, passOn: j.pass_on, gradeOnly: j.grade_only, partOf: j.part_of,
        }
        return [{ name: j.subject as string, cells, scored }]
      })
      const known = lines.flatMap((l) => (l.scored ? [l.scored] : []))
      const judged = judge(known, grades, pass, five)
      return {
        m, missing, percent: judged.percent ? (examId ? judged.percent.exam : judged.percent.year) : null, pass: judged.pass, card: cards.get(m.id),
        lines: [
          ...lines.map((l) => ({ name: l.name, cells: l.scored?.gradeOnly ? l.cells.map(() => '') : l.cells, percent: l.scored && !l.scored.gradeOnly ? l.scored.percent : null, ...(l.scored ? judged.lines[known.indexOf(l.scored)]! : { grade: '', pass: null }) })),
          ...judged.joined.map((u) => ({ name: `${u.name}, together`, cells: columns.map(() => ''), percent: u.percent, grade: u.grade, pass: u.pass })),
        ],
      }
    })
    const rank = ranks(rows.map((r) => (r.missing.length ? null : r.percent)))
    return {
      // Someone who moved here may already have a card from their earlier section. It stays as it is.
      published: rows.some((r) => r.card?.published_at && r.card.batch_id === b.id),
      rows: rows.map((r, i) => {
        const a = attendance.get(r.m.id)
        const d = r.m.details as Row
        return {
          id: r.m.id as string, name: r.m.name as string, missing: r.missing, remark: (r.card?.remark ?? '') as string, cardId: r.card?.id as string | undefined, publishedAt: r.card?.published_at ?? null,
          card: (r.card?.data ?? {
            title: examId ? exams[0]!.name : 'Year report', school,
            student: { name: r.m.name, admissionNo: r.m.admission_no, section: b.section, year: b.year, birthDate: d.birthDate ?? '', fatherName: d.fatherName ?? '', motherName: d.motherName ?? '' },
            columns: shows.includes('marks') ? columns : [],
            subjects: r.lines.map((l) => ({ name: l.name, cells: shows.includes('marks') ? l.cells : [], percent: shows.includes('marks') && l.percent !== null ? one(l.percent) : '', grade: l.grade, pass: l.pass, ...(l.pass === false && l.grade !== grades.at(-1)!.name && { note: 'Not passed' }) })),
            showsMarks: shows.includes('marks'),
            percent: r.percent === null ? '' : one(r.percent), grade: r.percent === null ? '' : gradeOf(r.percent, grades),
            result: r.percent === null ? 'Not assessed' : r.pass ? 'Pass' : 'Needs improvement',
            rank: shows.includes('rank') ? rank[i] : null, students: rows.length,
            attendance: shows.includes('attendance') && a ? { present: a.present, held: a.held } : null,
            remark: shows.includes('remarks') ? (r.card?.remark ?? '') : '', showsRemark: shows.includes('remarks'), classTeacher: b.class_teacher ?? '',
            grades: grades.map((g, k) => ({ name: g.name, range: `${g.from} to ${k ? grades[k - 1]!.from - 1 : 100}` })),
          }) as Row,
        }
      }),
    }
  }
  report(ctx: SchoolCtx, batchId: string, examId: string | null) {
    return this.db.tx(ctx, async (q) => {
      const b = await this.section(q, ctx, batchId)
      return { section: b.section, year: b.year, canPublish: ctx.access.exams === 'edit', canRemark: this.canRemark(ctx, b), ...(await this.work(q, b, examId)) }
    })
  }
  setRemark(ctx: SchoolCtx, batchId: string, examId: string | null, studentId: string, remark: string) {
    return this.db.tx(ctx, async (q) => {
      const b = await this.section(q, ctx, batchId)
      if (!this.canRemark(ctx, b)) throw new AppError(403, 'NOT_ALLOWED', 'Your role can see report cards but not change them.')
      if (b.status === 'passed') throw new AppError(409, 'BATCH_CLOSED', 'This year is over, so its report cards cannot be changed.')
      // Waits while the cards are being published, so that no remark is accepted and then missing.
      for (const p of await this.repo.batchPapers(q, batchId, examId)) await this.repo.lockPaper(q, p.id)
      const m = (await this.repo.members(q, batchId)).find((x) => x.id === studentId)
      if (!m) throw notFound('student')
      const old = (await this.repo.cards(q, [studentId], b.year_id, examId))[0]
      if (!(await this.repo.setRemark(q, ctx.schoolId, { studentId, yearId: b.year_id, examId, batchId, remark }))) throw new AppError(409, 'PUBLISHED', 'This report card is published. An admin must take it back before it can change.')
      await audit(q, ctx, 'changed', 'report remark', studentId, { name: m.name, remark: old?.remark ?? '' }, { remark })
    })
  }
  publish(ctx: SchoolCtx, batchId: string, examId: string | null) {
    return this.db.tx(ctx, async (q) => {
      const b = await this.section(q, ctx, batchId)
      // Marks cannot change while the cards are made from them.
      for (const p of await this.repo.batchPapers(q, batchId, examId)) await this.repo.lockPaper(q, p.id)
      const w = await this.work(q, b, examId)
      if (w.published && w.rows.every((r) => r.publishedAt)) throw new AppError(409, 'PUBLISHED', 'These report cards are already published.')
      if (!w.rows.length) throw new AppError(409, 'NO_STUDENTS', 'Nobody is in this section.')
      const due = w.rows.filter((r) => !r.publishedAt)
      const gaps = due.filter((r) => r.missing.length)
      if (gaps.length) throw new AppError(409, 'MARKS_MISSING', `Marks are missing for ${gaps.length} ${gaps.length === 1 ? 'student' : 'students'}. Enter them, or mark the student absent or excused.`)
      const parents = Map.groupBy(await this.students.familyOf(q, due.map((r) => r.id)), (p) => p.student_id)
      for (const r of due) {
        const id = await this.repo.publish(q, ctx.schoolId, { studentId: r.id, yearId: b.year_id, examId, batchId, data: r.card })
        await notify(q, ctx.schoolId, (parents.get(r.id) ?? []).map((p) => p.user_id), 'report', id, `${r.name}’s report card is ready: ${r.card.title}.`, `/my/reports?child=${r.id}`)
      }
      await audit(q, ctx, 'published', 'report cards', batchId, null, { section: b.section, report: w.rows[0]!.card.title, students: due.length })
      return { published: due.length }
    })
  }
  /** Takes back published cards so marks can be corrected. Parents stop seeing them until they are published again. */
  withdraw(ctx: SchoolCtx, batchId: string, examId: string | null, reason: string, studentId: string | null = null) {
    return this.db.tx(ctx, async (q) => {
      const b = await this.section(q, ctx, batchId)
      const ids = (await this.repo.withdraw(q, studentId ? [studentId] : (await this.repo.members(q, batchId)).map((m) => m.id), b.year_id, examId, batchId)).map((r) => r.id)
      if (!ids.length) throw new AppError(409, 'NOT_PUBLISHED', 'These report cards are not published.')
      await unnotify(q, 'report', ids)
      await audit(q, ctx, 'took back', 'report cards', batchId, { section: b.section, students: ids.length }, { reason })
    })
  }
  /** Every published card of one student, from every year. */
  student(ctx: SchoolCtx, id: string) {
    return this.db.tx(ctx, async (q) => {
      const s = await this.students.find(q, id, this.ownOnly(ctx))
      if (!s) throw notFound('student')
      if (ctx.access.exams === 'own' && s.class_teacher_id !== ctx.staffId) throw new AppError(403, 'NOT_ALLOWED', 'Only the class teacher or the office can see report cards.')
      return { name: s.name, cards: await this.published(q, id) }
    })
  }
  published(q: Tx, studentId: string) {
    return this.repo.published(q, studentId)
  }
}
