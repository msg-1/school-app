import { Injectable } from '@nestjs/common'
import { audit } from '../audit/audit.service.js'
import type { SchoolCtx } from '../common/context.js'
import { Db, type Row, type Tx } from '../common/db.js'
import { AppError, notFound } from '../common/errors.js'
import { SettingsService } from '../settings/settings.service.js'
import { AcademicsRepository, type Part } from './academics.repository.js'
import { OTHER_NAMES, TEMPLATES } from './templates.js'

const LABEL: Record<Part, string> = { courses: 'board', standards: 'class', subjects: 'subject' }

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
  constructor(private db: Db, private repo: AcademicsRepository, private settings: SettingsService) {}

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
    return this.db.tx(ctx, async (q) => {
      const s = await this.settings.values(q)
      const y = yearDates(startYear, s.yearStart, s.yearEnd)
      const current = (await this.repo.years(q)).find((x) => x.status === 'current')
      if (current && y.from <= current.starts_on) throw new AppError(409, 'YEAR_ORDER', `Add a year after ${current.name}.`)
      const id = await this.repo.addYear(q, ctx.schoolId, y.name, y.from, y.to, current ? 'future' : 'current')
      await audit(q, ctx, 'added', 'academic year', id, null, y)
      return { id }
    })
  }
  makeCurrent(ctx: SchoolCtx, id: string) {
    return this.db.tx(ctx, async (q) => {
      const y = await this.repo.year(q, id)
      if (!y) throw notFound('academic year')
      if (y.status !== 'future') throw new AppError(409, 'YEAR_ORDER', `${y.name} has already started.`)
      // Stops students being stranded in a locked section.
      if (await this.repo.studyingNow(q)) throw new AppError(409, 'STUDENTS_LEFT', 'Students are still in this year’s sections. Move them to next year first, from the Sections page.')
      await this.repo.makeCurrent(q, id)
      await audit(q, ctx, 'started', 'academic year', id, null, { name: y.name })
    })
  }

  structure(ctx: SchoolCtx) {
    return this.db.tx(ctx, async (q) => {
      const subjects = await this.repo.subjects(q)
      const standards = (await this.repo.standards(q)).map((s) => ({ ...s, subjects: subjects.filter((x) => x.standard_id === s.id) }))
      const courses = (await this.repo.courses(q)).map((c) => ({ ...c, classes: standards.filter((s: Row) => s.course_id === c.id) }))
      const names = new Set(courses.map((c: Row) => c.name))
      return { courses, templates: TEMPLATES.map((t) => ({ key: t.key, name: t.name, classes: t.classes.length, added: names.has(t.name) })) }
    })
  }
  addTemplates(ctx: SchoolCtx, keys: string[]) {
    return this.db.tx(ctx, async (q) => {
      for (const t of TEMPLATES.filter((t) => keys.includes(t.key))) {
        const courseId = await this.repo.addCourse(q, ctx.schoolId, t.name)
        for (const c of t.classes) {
          const standardId = await this.repo.addStandard(q, ctx.schoolId, courseId, c.name, OTHER_NAMES[c.name] ?? '')
          for (const s of c.subjects) await this.repo.addSubject(q, ctx.schoolId, standardId, s.replace('?', ''), s.endsWith('?'))
        }
        await audit(q, ctx, 'added', 'board', courseId, null, { name: t.name, classes: t.classes.length })
      }
    })
  }
  addCourse(ctx: SchoolCtx, name: string) {
    return this.added(ctx, 'courses', { name }, (q) => this.repo.addCourse(q, ctx.schoolId, name))
  }
  addStandard(ctx: SchoolCtx, courseId: string, name: string, otherNames: string) {
    return this.added(ctx, 'standards', { name, otherNames }, (q) => this.repo.addStandard(q, ctx.schoolId, courseId, name, otherNames))
  }
  addSubject(ctx: SchoolCtx, standardId: string, name: string, elective: boolean) {
    return this.added(ctx, 'subjects', { name, elective }, (q) => this.repo.addSubject(q, ctx.schoolId, standardId, name, elective))
  }
  private added(ctx: SchoolCtx, part: Part, after: Row, add: (q: Tx) => Promise<string>) {
    return this.db.tx(ctx, async (q) => {
      const id = await add(q)
      await audit(q, ctx, 'added', LABEL[part], id, null, after)
      return { id }
    })
  }
  changePart(ctx: SchoolCtx, part: Part, id: string, name: string, elective?: boolean, otherNames?: string) {
    return this.db.tx(ctx, async (q) => {
      const old = await this.repo.part(q, part, id)
      if (!old) throw notFound(LABEL[part])
      await this.repo.rename(q, part, id, name)
      if (part === 'subjects' && elective !== undefined) await this.repo.setElective(q, id, elective)
      if (part === 'standards' && otherNames !== undefined) await this.repo.setOtherNames(q, id, otherNames)
      await audit(q, ctx, 'changed', LABEL[part], id, { name: old.name, elective: old.is_elective, otherNames: old.other_names }, { name, elective, otherNames })
    })
  }
  removePart(ctx: SchoolCtx, part: Part, id: string) {
    return this.db.tx(ctx, async (q) => {
      const old = await this.repo.part(q, part, id)
      if (!old) throw notFound(LABEL[part])
      try {
        await this.repo.remove(q, part, id)
      } catch (e) {
        if ((e as { code?: string }).code !== '23503') throw e
        throw new AppError(409, 'IN_USE', part === 'courses' ? 'Remove its classes first.' : `This ${LABEL[part]} is in use, so it cannot be removed.`)
      }
      await audit(q, ctx, 'removed', LABEL[part], id, { name: old.name }, null)
    })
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
      if (!(await this.repo.part(q, 'standards', b.standardId))) throw notFound('class')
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
      try {
        await this.repo.removeBatch(q, id)
      } catch (e) {
        if ((e as { code?: string }).code !== '23503') throw e
        throw new AppError(409, 'IN_USE', 'Students, attendance, tests, exams or diary notes belong to this section, so it cannot be removed.')
      }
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
