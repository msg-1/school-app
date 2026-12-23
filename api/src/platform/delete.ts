import { Body, Controller, Delete, HttpCode, Injectable, Param } from '@nestjs/common'
import { z } from 'zod'
import { audit } from '../audit/audit.service.js'
import { type Ctx, type SchoolCtx, Who } from '../common/context.js'
import { Db, TODAY } from '../common/db.js'
import { AppError, notFound } from '../common/errors.js'
import { PlatformOwner } from '../common/guard.js'
import { text, Valid } from '../common/validate.js'
import { StaffRepository } from '../staff/staff.repository.js'

const Named = z.object({ name: text('the name of the school') })

/** What nobody in a school can do: delete for good. The rules and the work are in the database, see migration 012. All but the first work in the school that is open. */
@Injectable()
export class DeleteService {
  constructor(private db: Db, private staff: StaffRepository) {}

  /** The school's own audit log goes too, so `deleted_schools` keeps who did it and when. */
  async school(ctx: Ctx, id: string, name: string) {
    await this.db.tx({ ...ctx, schoolId: id }, async (q) => {
      const s = await q.one('select name, is_on from schools where id = $1 for update', [id])
      if (!s) throw notFound('school')
      if (s.is_on) throw new AppError(409, 'STILL_ACTIVE', 'Pause the school first. Then you can delete it.')
      if (s.name.replace(/\s+/g, ' ') !== name.replace(/\s+/g, ' ')) throw new AppError(400, 'WRONG_NAME', 'This is not the name of the school.', { name: 'Type the name exactly as it is shown.' })
      await q.rows('select delete_school($1, $2)', [id, ctx.userId])
    })
  }
  async student(ctx: SchoolCtx, id: string) {
    await this.db.tx(ctx, async (q) => {
      const s = await q.one(`select trim(first_name || ' ' || last_name) as name, admission_no from students where id = $1 for update`, [id])
      if (!s) throw notFound('student')
      const paid = await q.rows(`select receipt_no, reversed_on, to_char(paid_on, 'YYYY-MM') <> to_char(coalesce(reversed_on, ${TODAY}), 'YYYY-MM') as over_months from payments where student_id = $1 order by seq`, [id])
      // Said first, so that nobody cancels a receipt for nothing.
      if (paid.some((p) => p.over_months)) throw new AppError(409, 'IN_ACCOUNTS', `${s.name} has a payment from an earlier month, and the accounts of that month need it. Record an exit instead.`)
      if (paid.some((p) => !p.reversed_on)) throw new AppError(409, 'HAS_PAID', `${s.name} has payments, and the school’s accounts need them. Cancel each payment first, or record an exit instead.`)
      await q.rows('select delete_student($1)', [id])
      await audit(q, ctx, 'deleted', 'student', id, { ...s, ...(paid.length && { cancelledReceipts: paid.map((p) => p.receipt_no) }) }, null)
    })
  }
  async member(ctx: SchoolCtx, id: string) {
    await this.db.tx(ctx, async (q) => {
      await this.staff.lock(q)
      const s = await this.staff.find(q, id)
      if (!s) throw notFound('staff member')
      if (s.roles.includes('admin')) throw new AppError(409, 'LAST_ADMIN', 'A school always needs a head. Make another person the head first.')
      await q.rows('select delete_staff($1)', [id])
      await audit(q, ctx, 'deleted', 'staff', id, { name: `${s.first_name} ${s.last_name}`.trim(), roles: s.roles }, null)
    })
  }
  async message(ctx: SchoolCtx, id: string) {
    await this.db.tx(ctx, async (q) => {
      const m = /^\d{1,18}$/.test(id) && (await q.one('select body from diary_messages where id = $1', [id]))
      if (!m) throw notFound('message')
      await q.rows('select delete_message($1)', [id])
      await audit(q, ctx, 'deleted', 'diary message', id, { message: m.body }, null)
    })
  }
}

@Controller('platform')
export class DeleteController {
  constructor(private service: DeleteService) {}
  @Delete('schools/:id') @HttpCode(204) @PlatformOwner()
  async school(@Who() ctx: Ctx, @Param('id') id: string, @Body(new Valid(Named)) b: z.infer<typeof Named>) {
    await this.service.school(ctx, id, b.name)
  }
  @Delete('students/:id') @HttpCode(204) @PlatformOwner()
  async student(@Who() ctx: SchoolCtx, @Param('id') id: string) {
    await this.service.student(ctx, id)
  }
  @Delete('staff/:id') @HttpCode(204) @PlatformOwner()
  async member(@Who() ctx: SchoolCtx, @Param('id') id: string) {
    await this.service.member(ctx, id)
  }
  @Delete('messages/:id') @HttpCode(204) @PlatformOwner()
  async message(@Who() ctx: SchoolCtx, @Param('id') id: string) {
    await this.service.message(ctx, id)
  }
}
