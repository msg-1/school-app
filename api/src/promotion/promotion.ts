import { Body, Controller, Get, Injectable, Param, Post } from '@nestjs/common'
import { z } from 'zod'
import { audit } from '../audit/audit.service.js'
import { type SchoolCtx, Who } from '../common/context.js'
import { Db, type Tx } from '../common/db.js'
import { AppError, notFound } from '../common/errors.js'
import { Needs } from '../common/guard.js'
import { id, Valid } from '../common/validate.js'
import { FeesRepository } from '../fees/fees.repository.js'
import { FeesService } from '../fees/fees.service.js'
import { StudentsRepository } from '../students/students.repository.js'

const Promote = z.object({
  moves: z.array(z.object({ studentId: id, toBatchId: id })).min(1, 'Choose at least one student.').max(500),
  carryDues: z.boolean().default(false),
})

@Injectable()
export class PromotionRepository {
  students(q: Tx, batchId: string) {
    return q.rows(
      `select c.id, trim(c.first_name || ' ' || c.last_name) as name, c.admission_no, coalesce((select sum(f.due_paise) from fee_balances f where f.student_id = c.id), 0)::bigint as due_paise
       from enrolments e join students c on c.id = e.student_id where e.batch_id = $1 and e.to_date is null order by lower(c.first_name), lower(c.last_name), c.id`,
      [batchId],
    )
  }
  /** Sections of the coming year. The suggested one is the next class with the same section name. */
  targets(q: Tx, fromId: string) {
    return q.rows(
      `with here as (select b.name, b.standard_id, t.course_id, t.position, c.position as course_position from batches b join standards t on t.id = b.standard_id join courses c on c.id = t.course_id where b.id = $1),
         next as (select t.id from standards t join courses c on c.id = t.course_id, here h where (c.position, t.position) > (h.course_position, h.position) order by c.position, t.position limit 1)
       select b.id, t.name || ' ' || b.name as section, y.name as year, b.standard_id = (select id from next) and b.name = (select name from here) as suggested, b.standard_id = (select standard_id from here) as same_class
       from batches b join standards t on t.id = b.standard_id join courses c on c.id = t.course_id join academic_years y on y.id = b.year_id and y.status = 'future' order by y.starts_on, c.position, t.position, b.name`,
      [fromId],
    )
  }
}

@Injectable()
export class PromotionService {
  constructor(private db: Db, private repo: PromotionRepository, private students: StudentsRepository, private fees: FeesService, private feesRepo: FeesRepository) {}

  private async from(q: Tx, id: string) {
    const b = await this.students.batch(q, id)
    if (!b) throw notFound('section')
    if (b.status !== 'current') throw new AppError(409, 'BATCH_CLOSED', 'Choose a section of the current year.')
    return b
  }
  plan(ctx: SchoolCtx, id: string) {
    return this.db.tx(ctx, async (q) => ({ section: (await this.from(q, id)).section, targets: await this.repo.targets(q, id), students: await this.repo.students(q, id) }))
  }
  /** Ends this year's place on its last day and starts the new one on the first day of the next year. */
  promote(ctx: SchoolCtx, id: string, moves: { studentId: string; toBatchId: string }[], carryDues: boolean) {
    return this.db.tx(ctx, async (q) => {
      await this.feesRepo.turn(q)
      const from = await this.from(q, id)
      const ids = moves.map((m) => m.studentId)
      await this.feesRepo.lock(q, ids)
      const here = new Map((await this.repo.students(q, id)).map((s) => [s.id as string, s]))
      if (new Set(ids).size < ids.length || ids.some((s) => !here.has(s))) throw new AppError(409, 'LIST_CHANGED', 'This section’s students have changed. Refresh the page.')
      const owing = moves.map((m) => here.get(m.studentId)!).filter((s) => s.due_paise > 0)
      if (owing.length && !carryDues && ctx.modules?.includes('fees') !== false)
        throw new AppError(409, 'DUES_LEFT', `${owing.length} ${owing.length === 1 ? 'student has' : 'students have'} unpaid fees. Collect or waive them, or tick the box to carry them forward.`)
      for (const [toId, list] of Map.groupBy(moves, (m) => m.toBatchId)) {
        const to = await this.students.batch(q, toId)
        if (!to || to.status !== 'future') throw new AppError(409, 'BATCH_CLOSED', 'Choose a section of the coming year.')
        for (const m of list) {
          await this.students.closeEnrolment(q, m.studentId, from.ends_on)
          await this.students.enrol(q, ctx.schoolId, m.studentId, toId, to.starts_on)
        }
        await audit(q, ctx, 'moved up', 'students', id, { section: from.section }, { section: to.section, students: list.map((m) => here.get(m.studentId)!.name) })
      }
      await this.fees.syncStudents(q, ids)
      return { moved: ids.length }
    })
  }
}

@Controller('promotion')
export class PromotionController {
  constructor(private service: PromotionService) {}
  @Get(':id') @Needs('batches', 'edit')
  plan(@Who() ctx: SchoolCtx, @Param('id') batchId: string) {
    return this.service.plan(ctx, batchId)
  }
  @Post(':id') @Needs('batches', 'edit')
  promote(@Who() ctx: SchoolCtx, @Param('id') batchId: string, @Body(new Valid(Promote)) b: z.infer<typeof Promote>) {
    return this.service.promote(ctx, batchId, b.moves, b.carryDues)
  }
}
