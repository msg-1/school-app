import { Body, Controller, Delete, Get, HttpCode, Injectable, Param, Post, Put } from '@nestjs/common'
import { z } from 'zod'
import { audit } from '../audit/audit.service.js'
import { type SchoolCtx, Who } from '../common/context.js'
import { Db, type Tx } from '../common/db.js'
import { notFound } from '../common/errors.js'
import { Needs } from '../common/guard.js'
import { date, text, Valid } from '../common/validate.js'

const Holiday = z
  .object({ from: date, to: date, reason: text('a reason', 80) })
  .refine((h) => h.to >= h.from, { message: 'The last day cannot be before the first.', path: ['to'] })
type HolidayInput = z.infer<typeof Holiday>

@Injectable()
export class HolidaysRepository {
  list(q: Tx) {
    return q.rows(
      `select h.id, h.from_date, h.to_date, h.reason, h.to_date - h.from_date + 1 as days, trim(s.first_name || ' ' || s.last_name) as added_by
       from holidays h left join staff s on s.user_id = h.added_by and s.school_id = h.school_id order by h.from_date desc`,
    )
  }
  find(q: Tx, id: string) {
    return q.one('select from_date, to_date, reason from holidays where id = $1', [id])
  }
  async add(q: Tx, ctx: SchoolCtx, h: HolidayInput) {
    return (await q.one<{ id: string }>('insert into holidays (school_id, from_date, to_date, reason, added_by) values ($1, $2, $3, $4, $5) returning id', [ctx.schoolId, h.from, h.to, h.reason, ctx.userId]))!.id
  }
  update(q: Tx, id: string, h: HolidayInput) {
    return q.rows('update holidays set from_date = $2, to_date = $3, reason = $4 where id = $1', [id, h.from, h.to, h.reason])
  }
  /** Nobody was absent on a holiday. */
  dropAbsences(q: Tx, h: HolidayInput) {
    return q.rows(`delete from notifications where school_id = current_school() and type = 'absence' and split_part(ref, '/', 2) between $1 and $2`, [h.from, h.to])
  }
  remove(q: Tx, id: string) {
    return q.rows('delete from holidays where id = $1', [id])
  }
}

@Injectable()
export class HolidaysService {
  constructor(private db: Db, private repo: HolidaysRepository) {}
  list(ctx: SchoolCtx) {
    return this.db.tx(ctx, (q) => this.repo.list(q))
  }
  add(ctx: SchoolCtx, h: HolidayInput) {
    return this.db.tx(ctx, async (q) => {
      const id = await this.repo.add(q, ctx, h)
      await this.repo.dropAbsences(q, h)
      await audit(q, ctx, 'added', 'holiday', id, null, h)
      return { id }
    })
  }
  update(ctx: SchoolCtx, id: string, h: HolidayInput) {
    return this.db.tx(ctx, async (q) => {
      const old = await this.repo.find(q, id)
      if (!old) throw notFound('holiday')
      await this.repo.update(q, id, h)
      await this.repo.dropAbsences(q, h)
      await audit(q, ctx, 'changed', 'holiday', id, { from: old.from_date, to: old.to_date, reason: old.reason }, h)
    })
  }
  remove(ctx: SchoolCtx, id: string) {
    return this.db.tx(ctx, async (q) => {
      const old = await this.repo.find(q, id)
      if (!old) throw notFound('holiday')
      await this.repo.remove(q, id)
      await audit(q, ctx, 'removed', 'holiday', id, { from: old.from_date, to: old.to_date, reason: old.reason }, null)
    })
  }
}

@Controller('holidays')
export class HolidaysController {
  constructor(private service: HolidaysService) {}
  @Get() @Needs('holidays', 'view')
  list(@Who() ctx: SchoolCtx) {
    return this.service.list(ctx)
  }
  @Post() @Needs('holidays', 'edit')
  add(@Who() ctx: SchoolCtx, @Body(new Valid(Holiday)) h: HolidayInput) {
    return this.service.add(ctx, h)
  }
  @Put(':id') @HttpCode(204) @Needs('holidays', 'edit')
  async update(@Who() ctx: SchoolCtx, @Param('id') id: string, @Body(new Valid(Holiday)) h: HolidayInput) {
    await this.service.update(ctx, id, h)
  }
  @Delete(':id') @HttpCode(204) @Needs('holidays', 'edit')
  async remove(@Who() ctx: SchoolCtx, @Param('id') id: string) {
    await this.service.remove(ctx, id)
  }
}
