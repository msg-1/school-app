import { Body, Controller, Get, Injectable, Param, Post } from '@nestjs/common'
import { z } from 'zod'
import { AcademicsRepository } from '../academics/academics.repository.js'
import { TEMPLATES } from '../academics/templates.js'
import { audit } from '../audit/audit.service.js'
import { type SchoolCtx, Who } from '../common/context.js'
import { Db, type Tx } from '../common/db.js'
import { AppError, notFound } from '../common/errors.js'
import { Needs } from '../common/guard.js'
import { id, Valid } from '../common/validate.js'
import { FeesRepository } from '../fees/fees.repository.js'
import { FeesService } from '../fees/fees.service.js'
import { StudentsRepository } from '../students/students.repository.js'
import { classAfter } from './next.js'

const ids = z.array(id).max(500).default([])
const Promote = z.object({
  moves: z.array(z.object({ studentId: id, toBatchId: id })).max(500).default([]),
  /** They leave the school when this year ends. */
  leaving: ids,
  /** Nothing is decided about them any more. */
  undecided: ids,
  carryDues: z.boolean().default(false),
}).refine((b) => b.moves.length + b.leaving.length + b.undecided.length > 0, 'Choose at least one student.')

@Injectable()
export class PromotionRepository {
  /** Everyone in this year's sections, or in one of them. Those already moved have `next`. */
  students(q: Tx, batchId: string | null) {
    return q.rows(
      `select c.id, e.batch_id, trim(c.first_name || ' ' || c.last_name) as name, c.admission_no, e.to_date is null as is_here, e.leaves_after, n.section as next, coalesce(f.due_paise, 0)::bigint as due_paise
       from enrolments e join students c on c.id = e.student_id join batches b on b.id = e.batch_id join academic_years y on y.id = b.year_id and y.status = 'current'
       left join lateral (select t.name || ' ' || nb.name as section from enrolments x join batches nb on nb.id = x.batch_id join standards t on t.id = nb.standard_id join academic_years ny on ny.id = nb.year_id and ny.status = 'future' where x.student_id = c.id and x.to_date is null) n on true
       left join (select student_id, sum(due_paise) as due_paise from fee_balances group by 1) f on f.student_id = c.id
       where ($1::uuid is null or e.batch_id = $1) and (e.to_date is null or e.to_date = y.ends_on and n.section is not null)
       order by lower(c.first_name), lower(c.last_name), c.id`,
      [batchId],
    )
  }
  sections(q: Tx) {
    return q.rows(
      `select b.id, b.name, b.standard_id, t.name as class from batches b join standards t on t.id = b.standard_id join courses c on c.id = t.course_id join academic_years y on y.id = b.year_id and y.status = 'current' order by c.position, t.position, b.name`,
    )
  }
  targets(q: Tx) {
    return q.rows(
      `select b.id, b.name, b.standard_id, t.name || ' ' || b.name as section from batches b join standards t on t.id = b.standard_id join courses c on c.id = t.course_id
       where b.year_id = (select id from academic_years where status = 'future' order by starts_on limit 1) order by c.position, t.position, b.name`,
    )
  }
  decide(q: Tx, batchId: string, studentIds: string[], leaves: boolean) {
    return q.rows('update enrolments set leaves_after = $3 where batch_id = $1 and student_id = any($2) and to_date is null', [batchId, studentIds, leaves])
  }
}

@Injectable()
export class PromotionService {
  constructor(private db: Db, private repo: PromotionRepository, private students: StudentsRepository, private fees: FeesService, private feesRepo: FeesRepository, private academics: AcademicsRepository) {}

  private async from(q: Tx, id: string) {
    const b = await this.students.batch(q, id)
    if (!b) throw notFound('section')
    if (b.status !== 'current') throw new AppError(409, 'BATCH_CLOSED', 'Choose a section of the current year.')
    return b
  }
  /** The whole school at once. The screen suggests where everyone goes, and the office changes only the exceptions. */
  plan(ctx: SchoolCtx) {
    return this.db.tx(ctx, async (q) => {
      const years = await this.academics.years(q)
      const boards = new Map((await this.academics.courses(q)).map((c) => [c.id, TEMPLATES.find((t) => t.key === c.template_key)?.board ?? null]))
      const classes = (await this.academics.standards(q)).map((c) => ({ id: c.id, name: c.name, courseId: c.course_id, board: boards.get(c.course_id) ?? null }))
      const students = Map.groupBy(await this.repo.students(q, null), (s) => s.batch_id as string)
      return {
        year: years.find((y) => y.status === 'current') ?? null,
        next: years.findLast((y) => y.status === 'future') ?? null,
        targets: await this.repo.targets(q),
        sections: (await this.repo.sections(q)).map((b) => ({ ...b, after: classAfter(classes, classes.find((c) => c.id === b.standard_id)!), students: students.get(b.id) ?? [] })),
      }
    })
  }
  /** Ends this year's place on its last day and starts the new one on the first day of the next year. */
  promote(ctx: SchoolCtx, id: string, { moves, leaving, undecided, carryDues }: z.infer<typeof Promote>) {
    return this.db.tx(ctx, async (q) => {
      await this.feesRepo.turn(q)
      const from = await this.from(q, id)
      const ids = moves.map((m) => m.studentId)
      await this.feesRepo.lock(q, ids)
      const here = new Map((await this.repo.students(q, id)).filter((s) => s.is_here).map((s) => [s.id as string, s]))
      const named = [...ids, ...leaving, ...undecided]
      if (new Set(named).size < named.length || named.some((s) => !here.has(s))) throw new AppError(409, 'LIST_CHANGED', 'This section’s students have changed. Refresh the page.')
      const owing = moves.map((m) => here.get(m.studentId)!).filter((s) => s.due_paise > 0)
      if (owing.length && !carryDues && ctx.modules?.includes('fees') !== false)
        throw new AppError(409, 'DUES_LEFT', `${owing.length} ${owing.length === 1 ? 'student has' : 'students have'} unpaid fees. Collect or waive them, or tick the box to carry them forward.`)
      // Also for those who move, so that the mark does not come back if the move is undone.
      await this.repo.decide(q, id, [...ids, ...undecided], false)
      await this.repo.decide(q, id, leaving, true)
      const names = (list: string[]) => list.map((s) => here.get(s)!.name)
      if (leaving.length + undecided.length) await audit(q, ctx, 'reviewed', 'students', id, { section: from.section }, { ...(leaving.length && { leaving: names(leaving) }), ...(undecided.length && { undecided: names(undecided) }) })
      for (const [toId, list] of Map.groupBy(moves, (m) => m.toBatchId)) {
        const to = await this.students.batch(q, toId)
        if (!to || to.status !== 'future') throw new AppError(409, 'BATCH_CLOSED', 'Choose a section of the coming year.')
        for (const m of list) {
          await this.students.closeEnrolment(q, m.studentId, from.ends_on)
          await this.students.enrol(q, ctx.schoolId, m.studentId, toId, to.starts_on)
        }
        await audit(q, ctx, 'moved up', 'students', id, { section: from.section }, { section: to.section, students: names(list.map((m) => m.studentId)) })
      }
      if (ids.length) await this.fees.syncStudents(q, ids)
      return { moved: ids.length }
    })
  }
}

@Controller('promotion')
export class PromotionController {
  constructor(private service: PromotionService) {}
  @Get() @Needs('batches', 'edit')
  plan(@Who() ctx: SchoolCtx) {
    return this.service.plan(ctx)
  }
  @Post(':id') @Needs('batches', 'edit')
  promote(@Who() ctx: SchoolCtx, @Param('id') batchId: string, @Body(new Valid(Promote)) b: z.infer<typeof Promote>) {
    return this.service.promote(ctx, batchId, b)
  }
}
