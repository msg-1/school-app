import { randomUUID } from 'node:crypto'
import { Body, Controller, Delete, Get, HttpCode, Injectable, Param, Post, Put, Req } from '@nestjs/common'
import type { Request } from 'express'
import { z } from 'zod'
import { type Ctx, Who } from '../common/context.js'
import { Db, TODAY, type Tx } from '../common/db.js'
import { AppError, notFound } from '../common/errors.js'
import { PlatformOwner, Public } from '../common/guard.js'
import { PerAddress } from '../common/limits.js'
import { date, email, optionalText, phone, text, Valid } from '../common/validate.js'

/** When a live demo can be booked, in India's time. Change it here; the website asks for it. */
export const DEMO = { minutes: 30, weekdays: [1, 2, 3, 4, 5, 6], times: ['10:00', '10:30', '11:00', '11:30', '12:00', '14:00', '14:30', '15:00', '15:30', '16:00', '16:30'], daysAhead: 45 }
const TOPICS = ['new', 'support', 'partner'] as const
const [EACH, ALL] = [5, 300]

const Enquiry = z
  .object({
    kind: z.enum(['message', 'demo']),
    name: text('your name', 80),
    phone: phone.refine((v) => v, 'Enter a 10-digit mobile number.').transform((v) => v!),
    email: email.nullish().transform((v) => v ?? null),
    school: optionalText(120),
    city: optionalText(80),
    topic: z.enum(TOPICS).default('new'),
    message: optionalText(1000),
    on: date.nullish().transform((v) => v ?? null),
    at: z.string().max(5).nullish().transform((v) => v ?? null),
    // People do not see this box. A program that fills in every box does.
    website: z.string().max(500).default(''),
  })
  .superRefine((v, c) => {
    const need = (ok: unknown, path: string, message: string) => { if (!ok) c.addIssue({ code: 'custom', path: [path], message }) }
    if (v.kind === 'message') need(v.message, 'message', 'Enter your message.')
    else {
      need(v.email, 'email', 'Enter an email address.')
      need(v.school, 'school', 'Enter the school name.')
      need(v.on && v.at, 'on', 'Choose a date and a time.')
    }
  })
type EnquiryInput = z.infer<typeof Enquiry>
const Status = z.object({ status: z.enum(['new', 'done', 'cancelled']) })

@Injectable()
export class EnquiriesRepository {
  async today(q: Tx) {
    return (await q.one<{ today: string }>(`select ${TODAY} as today`))!.today
  }
  taken(q: Tx) {
    return q.rows<{ demo_on: string; demo_at: string }>('select * from taken_demo_times()')
  }
  async sentToday(q: Tx, phone: string) {
    // One at a time, so that many sent together cannot slip past the limit.
    await q.rows(`select pg_advisory_xact_lock(hashtext('enquiries'))`)
    return (await q.one<{ mine: number; everyone: number }>('select * from enquiries_today($1)', [phone]))!
  }
  add(q: Tx, b: EnquiryInput) {
    const demo = b.kind === 'demo'
    return q.rows(
      'insert into enquiries (id, kind, name, phone, email, school, city, topic, message, demo_on, demo_at) values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)',
      [randomUUID(), b.kind, b.name, b.phone, b.email, b.school, b.city, demo ? '' : b.topic, b.message, demo ? b.on : null, demo ? b.at : null],
    )
  }
  list(q: Tx) {
    // shortcut: shows the latest 500, add pages when there are more.
    return q.rows(`select id, kind, name, phone, email, school, city, topic, message, demo_on, demo_at, status, created_at from enquiries
      order by status = 'new' desc, case when status = 'new' then demo_on end nulls last, created_at desc limit 500`)
  }
  setStatus(q: Tx, id: string, status: string, userId: string) {
    return q.one(`update enquiries set status = $2, handled_by = case when $2 = 'new' then null else $3::uuid end, handled_at = case when $2 = 'new' then null else now() end where id = $1 returning id`, [id, status, userId])
  }
  remove(q: Tx, id: string) {
    return q.one('delete from enquiries where id = $1 returning id', [id])
  }
}

/** The public website sends these. Only the platform owner reads them. */
@Injectable()
export class EnquiriesService {
  constructor(private db: Db, private repo: EnquiriesRepository) {}

  /** The free times of the coming weeks, starting tomorrow. */
  async slots() {
    const [today, taken] = await this.db.tx(null, async (q) => [await this.repo.today(q), await this.repo.taken(q)] as const)
    const gone = new Set(taken.map((t) => `${t.demo_on} ${t.demo_at}`))
    const days = Array.from({ length: DEMO.daysAhead }, (_, i) => new Date(Date.parse(today) + (i + 1) * 86_400_000))
      .filter((d) => DEMO.weekdays.includes(d.getUTCDay()))
      .map((d) => d.toISOString().slice(0, 10))
      .map((on) => ({ on, times: DEMO.times.filter((at) => !gone.has(`${on} ${at}`)) }))
      .filter((d) => d.times.length)
    return { minutes: DEMO.minutes, today, days }
  }

  async send(b: EnquiryInput) {
    if (b.website) return
    if (b.kind === 'demo' && !(await this.slots()).days.some((d) => d.on === b.on && d.times.includes(b.at!))) throw this.taken()
    await this.db.tx(null, async (q) => {
      const sent = await this.repo.sentToday(q, b.phone)
      // shortcut: counts per phone number and in total, add a per-address limit at the proxy before public launch.
      if (sent.mine >= EACH || sent.everyone >= ALL) throw new AppError(429, 'TOO_MANY', 'We have received several requests today. Try again tomorrow.')
      await this.repo.add(q, b)
    }).catch((e) => { throw e?.constraint === 'enquiries_demo_time' ? this.taken() : e })
  }
  private taken() {
    return new AppError(409, 'TIME_TAKEN', 'This time is no longer free. Choose another time.', { on: 'Choose another time.' })
  }

  list(ctx: Ctx) {
    return this.db.tx(this.owner(ctx), (q) => this.repo.list(q))
  }
  async setStatus(ctx: Ctx, id: string, status: string) {
    await this.db.tx(this.owner(ctx), async (q) => { if (!(await this.repo.setStatus(q, id, status, ctx.userId))) throw notFound('enquiry') })
      .catch((e) => { throw e?.constraint === 'enquiries_demo_time' ? new AppError(409, 'TIME_TAKEN', 'Someone else has booked this time now.') : e })
  }
  async remove(ctx: Ctx, id: string) {
    await this.db.tx(this.owner(ctx), async (q) => { if (!(await this.repo.remove(q, id))) throw notFound('enquiry') })
  }
  private owner(ctx: Ctx) {
    return { schoolId: null, isPlatformOwner: ctx.isPlatformOwner }
  }
}

@Controller()
export class EnquiriesController {
  constructor(private service: EnquiriesService) {}
  private sent = new PerAddress(20, 60)
  @Get('public/demo-times') @Public()
  slots() {
    return this.service.slots()
  }
  @Post('public/enquiries') @HttpCode(204) @Public()
  async send(@Body(new Valid(Enquiry)) b: EnquiryInput, @Req() req: Request) {
    this.sent.use(req)
    await this.service.send(b)
  }
  @Get('platform/enquiries') @PlatformOwner()
  list(@Who() ctx: Ctx) {
    return this.service.list(ctx)
  }
  @Put('platform/enquiries/:id') @HttpCode(204) @PlatformOwner()
  async setStatus(@Who() ctx: Ctx, @Param('id') id: string, @Body(new Valid(Status)) b: z.infer<typeof Status>) {
    await this.service.setStatus(ctx, id, b.status)
  }
  @Delete('platform/enquiries/:id') @HttpCode(204) @PlatformOwner()
  async remove(@Who() ctx: Ctx, @Param('id') id: string) {
    await this.service.remove(ctx, id)
  }
}
