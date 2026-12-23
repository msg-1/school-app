import { Body, Controller, Get, HttpCode, Injectable, Put } from '@nestjs/common'
import { z } from 'zod'
import { audit } from '../audit/audit.service.js'
import { type SchoolCtx, Who } from '../common/context.js'
import { Db, type Row, type Tx } from '../common/db.js'
import { AppError } from '../common/errors.js'
import { Needs } from '../common/guard.js'
import { id, text, Valid } from '../common/validate.js'
import { SettingsService } from '../settings/settings.service.js'

const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Enter a time.')
const Periods = z.object({
  periods: z.array(z.object({ id: id.nullish(), name: text('a period name', 40), startsAt: time, endsAt: time, isBreak: z.boolean() })).max(20, 'Use 20 periods or fewer.'),
  /** The periods this page started from, so that one added meanwhile is not removed unseen. */
  known: z.array(id).max(100).optional(),
})
const Days = z.object({
  weekdays: z.array(z.int().min(0).max(6)).min(1, 'Choose at least one day.'),
  slots: z.array(z.object({ batchId: id, periodId: id, subjectId: id })).max(5000),
  /** What this page showed for these days, so that what someone else saved meanwhile is not lost. */
  known: z.array(z.object({ weekday: z.int(), batchId: id, periodId: id, subjectId: id })).max(35000).optional(),
})
type PeriodInput = z.infer<typeof Periods>['periods'][number]
type Slot = z.infer<typeof Days>['slots'][number]

const changed = () => new AppError(409, 'LIST_CHANGED', 'Someone else changed the timetable. Refresh the page.')

@Injectable()
export class TimetableRepository {
  /** Two people saving at once take turns. */
  turn(q: Tx) {
    return q.rows(`select pg_advisory_xact_lock(hashtextextended('timetable' || current_school(), 0))`)
  }
  periods(q: Tx) {
    return q.rows('select id, name, starts_at, ends_at, is_break from periods order by starts_at')
  }
  removePeriodsExcept(q: Tx, ids: string[]) {
    return q.rows('delete from periods where not id = any($1)', [ids])
  }
  updatePeriod(q: Tx, p: PeriodInput) {
    return q.rows('update periods set name = $2, starts_at = $3, ends_at = $4, is_break = $5 where id = $1 returning id', [p.id, p.name, p.startsAt, p.endsAt, p.isBreak])
  }
  async addPeriod(q: Tx, schoolId: string, p: PeriodInput) {
    return (await q.one<{ id: string }>('insert into periods (school_id, name, starts_at, ends_at, is_break) values ($1, $2, $3, $4, $5) returning id', [schoolId, p.name, p.startsAt, p.endsAt, p.isBreak]))!.id
  }
  clearBreaks(q: Tx) {
    return q.rows('delete from timetable_slots s using periods p where p.id = s.period_id and p.is_break')
  }
  batches(q: Tx) {
    return q.rows(
      `select b.id, t.name || ' ' || b.name as section, coalesce(jsonb_agg(jsonb_build_object('id', j.id, 'name', j.name, 'teacher_id', x.teacher_id, 'teacher', trim(s.first_name || ' ' || s.last_name)) order by j.position) filter (where j.id is not null), '[]') as subjects
       from batches b join standards t on t.id = b.standard_id join courses c on c.id = t.course_id join academic_years y on y.id = b.year_id and y.status = 'current'
       left join batch_subjects x on x.batch_id = b.id left join subjects j on j.id = x.subject_id left join staff s on s.id = x.teacher_id
       group by b.id, t.name, t.position, c.position order by c.position, t.position, b.name`,
    )
  }
  /** Filled periods this year. Each filter is skipped when null. */
  slots(q: Tx, by: { batchId?: string | null; teacherId?: string | null } = {}) {
    return q.rows(
      `select w.batch_id, w.weekday, w.period_id, w.subject_id, j.name as subject, x.teacher_id, trim(s.first_name || ' ' || s.last_name) as teacher, t.name || ' ' || b.name as section
       from timetable_slots w join batch_subjects x on x.batch_id = w.batch_id and x.subject_id = w.subject_id join subjects j on j.id = w.subject_id
       join batches b on b.id = w.batch_id join standards t on t.id = b.standard_id join academic_years y on y.id = b.year_id and y.status = 'current' left join staff s on s.id = x.teacher_id
       where ($1::uuid is null or w.batch_id = $1) and ($2::uuid is null or x.teacher_id = $2)`,
      [by.batchId ?? null, by.teacherId ?? null],
    )
  }
  async saveDay(q: Tx, schoolId: string, weekday: number, slots: Slot[]) {
    await q.rows(`delete from timetable_slots w using batches b, academic_years y where b.id = w.batch_id and y.id = b.year_id and y.status = 'current' and w.weekday = $1`, [weekday])
    await q.rows(
      `insert into timetable_slots select $1, x.b, $2, x.p, x.s from unnest($3::uuid[], $4::uuid[], $5::uuid[]) as x (b, p, s)`,
      [schoolId, weekday, slots.map((s) => s.batchId), slots.map((s) => s.periodId), slots.map((s) => s.subjectId)],
    )
  }
}

/** The same teacher in two sections at once. */
export function findClashes(slots: Row[]) {
  const same = Map.groupBy(slots.filter((s) => s.teacher_id), (s) => `${s.teacher_id}/${s.weekday}/${s.period_id}`)
  return [...same.values()].filter((g) => g.length > 1).map((g) => ({ teacher: g[0]!.teacher, weekday: g[0]!.weekday, periodId: g[0]!.period_id, sections: g.map((s) => s.section) }))
}

@Injectable()
export class TimetableService {
  constructor(private db: Db, private repo: TimetableRepository, private settings: SettingsService) {}

  async week(q: Tx) {
    const off = (await this.settings.values(q)).weeklyOff as string[]
    // School weeks start on Monday.
    return { weekdays: [1, 2, 3, 4, 5, 6, 0].filter((d) => !off.includes(String(d))), periods: await this.repo.periods(q) }
  }
  /** People with "own" access get only the periods they teach. */
  get(ctx: SchoolCtx) {
    return this.db.tx(ctx, async (q) => {
      const own = ctx.access.timetable === 'own'
      const slots = await this.repo.slots(q, { teacherId: own ? ctx.staffId : null })
      return { ...(await this.week(q)), slots, mine: ctx.staffId, batches: own ? [] : await this.repo.batches(q), clashes: own ? [] : findClashes(slots) }
    })
  }
  /** Gives back the id of each period, in the order sent, so that new ones can be filled at once. */
  savePeriods(ctx: SchoolCtx, list: PeriodInput[], known?: string[]) {
    const sorted = list.toSorted((a, b) => a.startsAt.localeCompare(b.startsAt))
    for (const [i, p] of sorted.entries()) {
      if (p.endsAt <= p.startsAt) throw new AppError(400, 'INVALID_INPUT', `${p.name} must end after it starts.`)
      const next = sorted[i + 1]
      if (next && next.startsAt < p.endsAt) throw new AppError(400, 'INVALID_INPUT', `${next.name} starts before ${p.name} ends.`)
    }
    return this.db.tx(ctx, async (q) => {
      await this.repo.turn(q)
      const old = await this.repo.periods(q)
      if (known && old.some((p) => !known.includes(p.id))) throw changed()
      await this.repo.removePeriodsExcept(q, sorted.flatMap((p) => p.id ?? []))
      const ids = new Map<PeriodInput, string>()
      for (const p of sorted)
        if (!p.id) ids.set(p, await this.repo.addPeriod(q, ctx.schoolId, p))
        else if (!(await this.repo.updatePeriod(q, p)).length) throw changed()
      await this.repo.clearBreaks(q)
      const show = (l: Row[]) => l.map((p) => `${p.name} ${p.starts_at ?? p.startsAt} to ${p.ends_at ?? p.endsAt}`)
      await audit(q, ctx, 'changed', 'periods', ctx.schoolId, { periods: show(old) }, { periods: show(sorted) })
      return { ids: list.map((p) => p.id ?? ids.get(p)!) }
    })
  }
  /** Replaces whole days, for every section. Clashes are allowed and reported, because some are on purpose, such as games. */
  saveDays(ctx: SchoolCtx, weekdays: number[], slots: Slot[], known?: (Slot & { weekday: number })[]) {
    return this.db.tx(ctx, async (q) => {
      await this.repo.turn(q)
      const line = (d: number, b: string, p: string, s: string) => [d, b, p, s].join()
      const now = known && (await this.repo.slots(q)).filter((s) => weekdays.includes(s.weekday)).map((s) => line(s.weekday, s.batch_id, s.period_id, s.subject_id)).sort()
      if (now && now.join() !== known.map((s) => line(s.weekday, s.batchId, s.periodId, s.subjectId)).sort().join()) throw changed()
      const batches = new Map((await this.repo.batches(q)).map((b) => [b.id, new Set((b.subjects as Row[]).map((s) => s.id))]))
      const teaching = new Set((await this.repo.periods(q)).filter((p) => !p.is_break).map((p) => p.id))
      if (slots.some((s) => !batches.get(s.batchId)?.has(s.subjectId) || !teaching.has(s.periodId)) || new Set(slots.map((s) => s.batchId + s.periodId)).size < slots.length)
        throw new AppError(409, 'LIST_CHANGED', 'Sections, subjects or periods have changed. Refresh the page.')
      for (const d of new Set(weekdays)) await this.repo.saveDay(q, ctx.schoolId, d, slots)
      const names = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']
      await audit(q, ctx, 'changed', 'timetable', ctx.schoolId, null, { days: weekdays.map((d) => names[d]), filledPeriods: slots.length })
    })
  }
}

@Controller('timetable')
export class TimetableController {
  constructor(private service: TimetableService) {}
  @Get() @Needs('timetable', 'own')
  get(@Who() ctx: SchoolCtx) {
    return this.service.get(ctx)
  }
  @Put('periods') @Needs('timetable', 'edit')
  periods(@Who() ctx: SchoolCtx, @Body(new Valid(Periods)) b: z.infer<typeof Periods>) {
    return this.service.savePeriods(ctx, b.periods, b.known)
  }
  @Put('days') @HttpCode(204) @Needs('timetable', 'edit')
  async days(@Who() ctx: SchoolCtx, @Body(new Valid(Days)) b: z.infer<typeof Days>) {
    await this.service.saveDays(ctx, b.weekdays, b.slots, b.known)
  }
}
