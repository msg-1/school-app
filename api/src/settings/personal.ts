import { Body, Controller, Delete, Get, HttpCode, Injectable, Param, Put } from '@nestjs/common'
import { z } from 'zod'
import { audit } from '../audit/audit.service.js'
import { type SchoolCtx, Who } from '../common/context.js'
import { Db, type Tx } from '../common/db.js'
import { AppError, notFound } from '../common/errors.js'
import { AdminOnly } from '../common/guard.js'
import { accessFor, type Area, AREA_KEYS, AREAS, type Level, LEVELS, type Override, type Role } from '../common/permissions.js'
import { Valid } from '../common/validate.js'
import { notify } from '../diary/notifications.js'
import { StaffRepository } from '../staff/staff.repository.js'
import { SettingsRepository } from './settings.repository.js'

/** Without a start it begins now. Without an end it lasts until the head stops it. */
const time = z.iso.datetime({ offset: true, error: 'Enter a day and a time.' }).nullish().transform((v) => v ?? null)
const period = { startsAt: time, endsAt: time }
const inOrder = (p: { startsAt: string | null; endsAt: string | null }) => !p.endsAt || Date.parse(p.endsAt) > Math.max(Date.now(), p.startsAt ? Date.parse(p.startsAt) : 0)
const late = { error: 'Choose a time after the start, and after now.', path: ['endsAt'] }
const Full = z.object(period).refine(inOrder, late)
const Areas = z
  .object({ ...period, areas: z.partialRecord(z.enum(AREA_KEYS as [Area, ...Area[]]), z.enum(LEVELS)) })
  .refine((b) => Object.entries(b.areas).every(([a, l]) => (AREAS[a as Area].allowed as readonly Level[]).includes(l)), { error: 'This level is not available here.' })
  .refine(inOrder, late)
type Period = z.infer<typeof Full>

const clock = (iso: string) => new Date(iso).toLocaleString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Kolkata' })
const when = (p: Period) => ({ from: p.startsAt ? clock(p.startsAt) : 'now', until: p.endsAt ? clock(p.endsAt) : 'the head stops it' })

/** What the head lets one person do: everything, or single areas in place of what their role gives. It ends by itself. */
@Injectable()
export class PersonalService {
  constructor(private db: Db, private staff: StaffRepository, private settings: SettingsRepository) {}

  /** Everyone but the head, with what their role gives and what they have of their own, now or later. */
  list(ctx: SchoolCtx) {
    return this.db.tx(ctx, async (q) => {
      const overrides = (await this.settings.overrides(q)) as Override[]
      const own = await q.rows('select staff_id, is_full, areas, starts_at, ends_at, starts_at <= now() as started from staff_access where coalesce(ends_at, $1) > now()', ['infinity'])
      return (await this.staff.list(q)).filter((s) => s.is_active && !s.roles.includes('admin')).map((s) => {
        const of = (full: boolean) => own.find((a) => a.staff_id === s.id && a.is_full === full) ?? null
        return { id: s.id, name: `${s.first_name} ${s.last_name}`.trim(), roles: s.roles, byRole: accessFor(s.roles as Role[], overrides, null), full: of(true), areas: of(false) }
      })
    })
  }
  give(ctx: SchoolCtx, id: string, p: Period) {
    return this.save(ctx, id, true, {}, p, `You have the head’s access from ${when(p).from} until ${when(p).until}.`)
  }
  setAreas(ctx: SchoolCtx, id: string, b: z.infer<typeof Areas>) {
    if (!Object.keys(b.areas).length) return this.stop(ctx, id, false)
    return this.save(ctx, id, false, b.areas, b, `The head changed which pages you can open, from ${when(b).from} until ${when(b).until}.`)
  }
  stop(ctx: SchoolCtx, id: string, full = true) {
    return this.db.tx(ctx, async (q) => {
      const s = await this.person(q, id)
      const [old] = await q.rows('delete from staff_access where staff_id = $1 and is_full = $2 returning areas, coalesce(ends_at, $3) > now() as live', [id, full, 'infinity'])
      if (!old?.live) return
      await audit(q, ctx, 'stopped', full ? 'full access' : 'access of one person', id, { name: s.name, ...old.areas }, null)
      await notify(q, ctx.schoolId, [s.user_id], 'access', ctx.requestId, full ? 'Your time with the head’s access has ended.' : 'You have the access of your role again.', '/')
    })
  }
  private save(ctx: SchoolCtx, id: string, full: boolean, areas: Record<string, string>, p: Period, words: string) {
    return this.db.tx(ctx, async (q) => {
      await this.staff.lock(q)
      const s = await this.person(q, id)
      const old = await q.one('select areas from staff_access where staff_id = $1 and is_full = $2', [id, full])
      await q.rows(
        `insert into staff_access (school_id, staff_id, is_full, areas, starts_at, ends_at, given_by) values ($1, $2, $3, $4, coalesce($5, now()), $6, $7)
         on conflict (staff_id, is_full) do update set areas = excluded.areas, starts_at = excluded.starts_at, ends_at = excluded.ends_at, given_by = excluded.given_by`,
        [ctx.schoolId, id, full, JSON.stringify(areas), p.startsAt, p.endsAt, ctx.userId])
      await audit(q, ctx, full ? 'gave' : 'changed', full ? 'full access' : 'access of one person', id, full ? null : (old?.areas ?? null), { name: s.name, ...areas, ...when(p) })
      await notify(q, ctx.schoolId, [s.user_id], 'access', ctx.requestId, words, '/')
    })
  }
  private async person(q: Tx, id: string) {
    const s = await this.staff.find(q, id)
    if (!s?.is_active) throw notFound('staff member')
    if (s.roles.includes('admin')) throw new AppError(409, 'ADMIN_FIXED', 'The head always has full access.')
    return { user_id: s.user_id as string, name: `${s.first_name} ${s.last_name}`.trim() }
  }
}

// Only the head: anyone else could give themselves more access, or more time.
@Controller('permissions/people')
export class PersonalController {
  constructor(private service: PersonalService) {}
  @Get() @AdminOnly()
  list(@Who() ctx: SchoolCtx) {
    return this.service.list(ctx)
  }
  @Put(':id/full') @HttpCode(204) @AdminOnly()
  async give(@Who() ctx: SchoolCtx, @Param('id') id: string, @Body(new Valid(Full)) b: Period) {
    await this.service.give(ctx, id, b)
  }
  @Delete(':id/full') @HttpCode(204) @AdminOnly()
  async stop(@Who() ctx: SchoolCtx, @Param('id') id: string) {
    await this.service.stop(ctx, id)
  }
  @Put(':id/areas') @HttpCode(204) @AdminOnly()
  async setAreas(@Who() ctx: SchoolCtx, @Param('id') id: string, @Body(new Valid(Areas)) b: z.infer<typeof Areas>) {
    await this.service.setAreas(ctx, id, b)
  }
}
