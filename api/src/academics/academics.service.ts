import { Injectable } from '@nestjs/common'
import { audit } from '../audit/audit.service.js'
import type { SchoolCtx } from '../common/context.js'
import { Db, type Row, type Tx } from '../common/db.js'
import { AppError, notFound } from '../common/errors.js'
import { RULE_KEYS, rulesOf } from '../settings/registry.js'
import { SettingsService } from '../settings/settings.service.js'
import { nice } from '../attendance/attendance.service.js'
import { StudentsService } from '../students/students.service.js'
import { AcademicsRepository } from './academics.repository.js'
import { BOARDS, OTHER_NAMES, subject, type SubjectInput, TEMPLATES } from './templates.js'

export type ClassInput = { name: string; otherNames: string; subjects: (SubjectInput & { id: string | null })[]; removed: string[] }

const usualPass = (s: Record<string, any>, templateKey: string | null) => s[RULE_KEYS[rulesOf(templateKey)].pass] as number
/** The rules of a subject that are not the usual ones, for the audit log. */
const ruleWords = (s: Row) => [
  s.pass_percent !== null && `pass mark ${s.pass_percent}%`, s.pass_on === 'both' && 'theory and internal passed separately', s.pass_on === 'theory' && 'passed on theory alone',
  s.grade_only && 'grade only', s.part_of && `part of ${s.part_of}`, s.theory_max !== null && `${s.theory_max} + ${s.internal_max} marks`,
].filter(Boolean).map((x) => ` (${x})`).join('')

/** 2026 with June to April gives 2026-27, from 1 June 2026 to 30 April 2027. */
export function yearDates(startYear: number, first: number, last: number) {
  const endYear = last < first ? startYear + 1 : startYear
  const two = (n: number) => String(n).padStart(2, '0')
  const lastDay = new Date(Date.UTC(endYear, last, 0)).getUTCDate()
  return {
    name: endYear === startYear ? `${startYear}` : `${startYear}-${two(endYear % 100)}`,
    from: `${startYear}-${two(first)}-01`,
    to: `${endYear}-${two(last)}-${two(lastDay)}`,
  }
}

@Injectable()
export class AcademicsService {
  constructor(private db: Db, private repo: AcademicsRepository, private settings: SettingsService, private students: StudentsService) {}

  school(ctx: SchoolCtx) {
    return this.db.tx(ctx, (q) => this.repo.school(q))
  }
  updateSchool(ctx: SchoolCtx, b: Row) {
    return this.db.tx(ctx, async (q) => {
      const old = await this.repo.school(q)
      await this.repo.updateSchool(q, b)
      await audit(q, ctx, 'changed', 'school', ctx.schoolId, old!, (await this.repo.school(q))!)
    })
  }

  years(ctx: SchoolCtx) {
    return this.db.tx(ctx, (q) => this.repo.years(q))
  }
  addYear(ctx: SchoolCtx, startYear: number) {
    return this.db.tx(ctx, (q) => this.newYear(q, ctx, startYear))
  }
  /** The next year, if it is not there yet, with the same sections and teachers as this one. The school then changes only what is different. */
  prepareNext(ctx: SchoolCtx, afterYearId: string) {
    return this.db.tx(ctx, async (q) => {
      const years = await this.repo.years(q)
      const current = years.find((y) => y.status === 'current')
      if (current?.id !== afterYearId) throw new AppError(409, 'LIST_CHANGED', 'The school year has changed. Refresh the page.')
      let next = years.findLast((y) => y.status === 'future')?.id as string | undefined
      if (!next) {
        if (ctx.access.school !== 'edit') throw new AppError(403, 'NOT_ALLOWED', 'Ask your school head to add the next year first.')
        next = (await this.newYear(q, ctx, Number(current.starts_on.slice(0, 4)) + 1)).id
      }
      const missing = await this.repo.sectionsToCopy(q, next)
      for (const b of missing) {
        const teacher = b.class_teacher_id && (await this.repo.isTeacher(q, b.class_teacher_id)) ? b.class_teacher_id : null
        await this.repo.copyTeachers(q, b.id, await this.repo.addBatch(q, ctx.schoolId, { name: b.name, standardId: b.standard_id, yearId: next, classTeacherId: teacher }))
      }
      if (missing.length) await audit(q, ctx, 'copied', 'sections', next, { year: current.name }, { year: (await this.repo.year(q, next))!.name, sections: missing.length })
      return { added: missing.length }
    })
  }
  private async newYear(q: Tx, ctx: SchoolCtx, startYear: number) {
    const s = await this.settings.values(q)
    const y = yearDates(startYear, s.yearStart, s.yearEnd)
    const current = (await this.repo.years(q)).find((x) => x.status === 'current')
    if (current && y.from <= current.starts_on) throw new AppError(409, 'YEAR_ORDER', `Add a year after ${current.name}.`)
    if (Date.parse(y.to) - Date.parse(y.from) < 180 * 86_400_000) throw new AppError(409, 'YEAR_SHORT', `This year would run only from ${nice(y.from)} to ${nice(y.to)}. Check the first and last month of the year in School settings.`)
    // After a change of months the new year may begin before this one ends. Nobody can sit in two sections on one day.
    if (current && y.from <= current.ends_on) {
      const end = new Date(Date.parse(y.from) - 86_400_000).toISOString().slice(0, 10)
      await this.repo.endYear(q, current.id, end)
      await audit(q, ctx, 'changed', 'academic year', current.id, { name: current.name, lastDay: current.ends_on }, { lastDay: end })
    }
    const id = await this.repo.addYear(q, ctx.schoolId, y.name, y.from, y.to, current ? 'future' : 'current')
    await audit(q, ctx, 'added', 'academic year', id, null, y)
    return { id }
  }
  makeCurrent(ctx: SchoolCtx, id: string) {
    return this.db.tx(ctx, async (q) => {
      const y = await this.repo.year(q, id)
      if (!y) throw notFound('academic year')
      if (y.status !== 'future') throw new AppError(409, 'YEAR_ORDER', `${y.name} has already started.`)
      // Waits for admissions being saved, and they wait for this.
      await this.students.turn(q)
      // Stops students being stranded in a locked section.
      const left = await this.repo.studyingNow(q)
      const undecided = left.filter((s) => !s.leaves_after).length
      if (undecided) throw new AppError(409, 'STUDENTS_LEFT', `${undecided} ${undecided === 1 ? 'student has' : 'students have'} no place in the next year yet. Open Move to next year on the Sections page.`)
      // Until then the teachers still need this year's registers. The next year can be prepared at any time.
      const now = (await this.repo.years(q)).find((x) => x.status === 'current')
      if (now && (await this.students.today(q)) <= now.ends_on) throw new AppError(409, 'YEAR_RUNNING', `${now.name} runs until ${nice(now.ends_on)}. You can start ${y.name} from the next day.`)
      const owing: string[] = []
      for (const s of left)
        try { await this.students.recordExit(q, ctx, s.student_id, s.last_day, '', `Left after ${s.section}`) } catch (e) {
          if (!(e instanceof AppError) || e.code !== 'DUES_LEFT') throw e
          owing.push(s.name)
        }
      if (owing.length) throw new AppError(409, 'DUES_LEFT', `${owing.length} leaving ${owing.length === 1 ? 'student' : 'students'} still ${owing.length === 1 ? 'owes' : 'owe'} fees: ${owing.slice(0, 5).join(', ')}${owing.length > 5 ? ' and others' : ''}. Collect or waive them first.`)
      await this.repo.makeCurrent(q, id)
      await audit(q, ctx, 'started', 'academic year', id, null, { name: y.name })
    })
  }

  structure(ctx: SchoolCtx) {
    return this.db.tx(ctx, async (q) => {
      const subjects = await this.repo.subjects(q)
      const standards = (await this.repo.standards(q)).map((s) => ({ ...s, subjects: subjects.filter((x) => x.standard_id === s.id) }))
      const s = await this.settings.values(q)
      const courses = (await this.repo.courses(q)).map((c) => ({ ...c, usual_pass: usualPass(s, c.template_key), board: TEMPLATES.find((t) => t.key === c.template_key)?.board ?? null, classes: standards.filter((s: Row) => s.course_id === c.id) }))
      const added = new Set(courses.map((c: Row) => c.template_key))
      return { courses, boards: BOARDS, usual_pass: usualPass(s, null), templates: TEMPLATES.filter((t) => !added.has(t.key)).map((t) => ({ key: t.key, board: t.board, name: t.name, other_names: t.other, usual_pass: usualPass(s, t.key), classes: t.classes.length, subjects: t.classes.reduce((n, c) => n + c.subjects.length, 0) })) }
    })
  }
  /** The boards a school runs: adds ready-made ones with their classes and subjects, stops some after this year, and runs some again. */
  setBoards(ctx: SchoolCtx, b: { add: string[]; stop: string[]; resume: string[]; pass: Record<string, number> }) {
    return this.db.tx(ctx, async (q) => {
      const pass = new Map(Object.entries(b.pass))
      const taken = new Set((await this.repo.standards(q)).map((s) => s.name))
      for (const t of TEMPLATES.filter((t) => b.add.includes(t.key))) {
        const courseId = await this.repo.addCourse(q, ctx.schoolId, t.name, t.other, t.key)
        for (const c of t.classes) {
          const standardId = await this.repo.addStandard(q, ctx.schoolId, courseId, taken.has(c.name) ? `${c.name} (${t.tag})` : c.name, OTHER_NAMES[c.name] ?? '')
          taken.add(c.name)
          for (const s of c.subjects) await this.repo.addSubject(q, ctx.schoolId, standardId, subject(s))
        }
        await audit(q, ctx, 'added', 'board', courseId, null, { name: t.name, classes: t.classes.length })
        if (pass.has(t.key)) await this.setPass(q, ctx, courseId, pass.get(t.key)!)
        pass.delete(t.key)
      }
      const year = b.stop.length ? (await this.repo.years(q)).find((y) => y.status === 'current') : null
      if (b.stop.length && !year) throw new AppError(409, 'NO_YEAR', 'Add this school year first. A board stops at the end of a year.')
      for (const [ids, to] of [[b.stop, year], [b.resume, null]] as const)
        for (const id of ids) {
          const old = await this.repo.part(q, 'courses', id)
          if (!old) throw notFound('board')
          await this.repo.setLastYear(q, id, to?.id ?? null)
          await audit(q, ctx, to ? 'stopped' : 'runs again', 'board', id, { name: old.name }, to ? { lastYear: to.name } : {})
        }
      for (const [id, percent] of pass) await this.setPass(q, ctx, id, percent)
    })
  }
  /** The usual pass mark is not stored, so that the board goes on following it. */
  private async setPass(q: Tx, ctx: SchoolCtx, id: string, percent: number) {
    const old = (await this.repo.courses(q)).find((c) => c.id === id)
    if (!old) throw notFound('board')
    const usual = usualPass(await this.settings.values(q), old.template_key)
    if (percent === (old.pass_percent ?? usual)) return
    await this.repo.setPass(q, id, percent === usual ? null : percent)
    await audit(q, ctx, 'changed', 'board', id, { name: old.name, passMark: old.pass_percent ?? usual }, { passMark: percent })
  }
  addCourse(ctx: SchoolCtx, name: string, otherNames: string, pass: number | null) {
    return this.db.tx(ctx, async (q) => {
      const id = await this.repo.addCourse(q, ctx.schoolId, name, otherNames, null)
      await audit(q, ctx, 'added', 'board', id, null, { name, otherNames })
      if (pass !== null) await this.setPass(q, ctx, id, pass)
      return { id }
    })
  }
  changeCourse(ctx: SchoolCtx, id: string, name: string, otherNames: string) {
    return this.db.tx(ctx, async (q) => {
      const old = await this.repo.part(q, 'courses', id)
      if (!old) throw notFound('board')
      await this.repo.rename(q, 'courses', id, name, otherNames)
      await audit(q, ctx, 'changed', 'board', id, { name: old.name, otherNames: old.other_names }, { name, otherNames })
    })
  }
  /**
   * A class with its subjects, all saved or none. Subjects keep the order they are sent in.
   * Removed ones are named, so that a subject someone else has just added is never dropped by an older page.
   */
  saveClass(ctx: SchoolCtx, courseId: string | null, classId: string | null, b: ClassInput) {
    return this.db.tx(ctx, async (q) => {
      const old = classId ? await this.repo.part(q, 'standards', classId) : null
      if (classId && !old) throw notFound('class')
      if (courseId && !(await this.repo.part(q, 'courses', courseId))) throw notFound('board')
      const mine = async (id: string) => (await this.repo.subjects(q)).filter((s) => s.standard_id === id)
      const show = async (id: string, name: string, otherNames: string) => ({ name, otherNames, subjects: (await mine(id)).map((s) => s.name + (s.is_elective ? ' (elective)' : '') + ruleWords(s)) })
      const before = old ? await show(old.id, old.name, old.other_names) : null
      const id: string = old?.id ?? (await this.repo.addStandard(q, ctx.schoolId, courseId!, b.name, b.otherNames))
      if (old) await this.repo.rename(q, 'standards', id, b.name, b.otherNames)
      const known = new Map((await mine(id)).map((s) => [s.id as string, s.name as string]))
      if (b.subjects.some((s) => s.id && !known.has(s.id))) throw new AppError(409, 'LIST_CHANGED', 'The subjects of this class have changed. Refresh the page.')
      for (const x of b.removed.filter((x) => known.has(x)))
        await this.inUse(`${known.get(x)} is used in a finished year, a test or an exam, so it cannot be deleted.`, () => this.repo.remove(q, 'subjects', x))
      for (const [i, s] of b.subjects.entries())
        if (s.id) await this.repo.updateSubject(q, s.id, s, i)
        else await this.repo.addSubject(q, ctx.schoolId, id, s, i)
      await audit(q, ctx, old ? 'changed' : 'added', 'class', id, before, await show(id, b.name, b.otherNames))
      return { id }
    })
  }
  removePart(ctx: SchoolCtx, part: 'courses' | 'standards', id: string) {
    const label = part === 'courses' ? 'board' : 'class'
    return this.db.tx(ctx, async (q) => {
      const old = await this.repo.part(q, part, id)
      if (!old) throw notFound(label)
      await this.inUse(part === 'courses' ? 'Delete its classes first.' : 'This class has sections, so it cannot be deleted.', () => this.repo.remove(q, part, id))
      await audit(q, ctx, 'removed', label, id, { name: old.name }, null)
    })
  }
  private async inUse(message: string, work: () => Promise<unknown>) {
    try {
      await work()
    } catch (e) {
      if ((e as { code?: string }).code !== '23503') throw e
      throw new AppError(409, 'IN_USE', message)
    }
  }

  batchesFor(ctx: SchoolCtx, area: 'students' | 'exams') {
    return this.db.tx(ctx, (q) => this.repo.batches(q, ctx.access[area] === 'own' ? ctx.staffId : null))
  }
  batches(ctx: SchoolCtx) {
    return this.db.tx(ctx, (q) => this.repo.batches(q, this.ownOnly(ctx)))
  }
  batch(ctx: SchoolCtx, id: string) {
    return this.db.tx(ctx, async (q) => ({ ...(await this.findBatch(q, ctx, id)), subjectList: await this.repo.batchSubjects(q, id) }))
  }
  teachers(ctx: SchoolCtx) {
    return this.db.tx(ctx, (q) => this.repo.teachers(q))
  }
  addBatch(ctx: SchoolCtx, b: { name: string; standardId: string; yearId: string; classTeacherId: string | null }) {
    return this.db.tx(ctx, async (q) => {
      const y = await this.repo.year(q, b.yearId)
      if (!y || y.status === 'passed') throw new AppError(409, 'BATCH_CLOSED', 'Choose the current year or a later one.')
      const board = await this.repo.boardOf(q, b.standardId)
      if (!board) throw notFound('class')
      if (board.last_year_starts && y.starts_on > board.last_year_starts) throw new AppError(409, 'BOARD_STOPPED', `${board.name} stops after ${board.last_year}. To go on with it, tick it again in School settings.`)
      await this.checkTeacher(q, b.classTeacherId)
      const id = await this.repo.addBatch(q, ctx.schoolId, b)
      await audit(q, ctx, 'added', 'section', id, null, { name: b.name, year: y.name })
      return { id }
    })
  }
  updateBatch(ctx: SchoolCtx, id: string, name: string, classTeacherId: string | null) {
    return this.db.tx(ctx, async (q) => {
      const old = await this.openBatch(q, ctx, id)
      await this.checkTeacher(q, classTeacherId)
      await this.repo.updateBatch(q, id, name, classTeacherId)
      const now = await this.findBatch(q, ctx, id)
      await audit(q, ctx, 'changed', 'section', id, { name: old.name, classTeacher: old.class_teacher }, { name, classTeacher: now.class_teacher })
    })
  }
  removeBatch(ctx: SchoolCtx, id: string) {
    return this.db.tx(ctx, async (q) => {
      const old = await this.openBatch(q, ctx, id)
      await this.inUse('Students, attendance, tests, exams or diary notes belong to this section, so it cannot be removed.', () => this.repo.removeBatch(q, id))
      await audit(q, ctx, 'removed', 'section', id, { name: `${old.standard} ${old.name}`, year: old.year }, null)
    })
  }
  setSubjectTeacher(ctx: SchoolCtx, id: string, subjectId: string, teacherId: string | null) {
    return this.db.tx(ctx, async (q) => {
      const b = await this.openBatch(q, ctx, id)
      await this.checkTeacher(q, teacherId)
      const old = (await this.repo.batchSubjects(q, id)).find((s) => s.id === subjectId)
      if (!old) throw notFound('subject')
      await this.repo.setSubjectTeacher(q, id, subjectId, teacherId)
      const now = (await this.repo.batchSubjects(q, id)).find((s) => s.id === subjectId)!
      await audit(q, ctx, 'changed', 'subject teacher', id, { section: `${b.standard} ${b.name}`, subject: old.name, teacher: old.teacher }, { teacher: now.teacher })
    })
  }

  private ownOnly = (ctx: SchoolCtx) => (ctx.access.batches === 'own' ? ctx.staffId : null)

  private async findBatch(q: Tx, ctx: SchoolCtx, id: string) {
    const b = (await this.repo.batches(q, this.ownOnly(ctx))).find((x) => x.id === id)
    if (!b) throw notFound('section')
    return b
  }
  private async openBatch(q: Tx, ctx: SchoolCtx, id: string) {
    const b = await this.findBatch(q, ctx, id)
    if (b.status === 'passed') throw new AppError(409, 'BATCH_CLOSED', `${b.year} is over, so its sections cannot be changed.`)
    return b
  }
  private async checkTeacher(q: Tx, id: string | null) {
    if (id && !(await this.repo.isTeacher(q, id))) throw new AppError(400, 'NOT_A_TEACHER', 'Choose an active staff member with the teacher role.')
  }
}
