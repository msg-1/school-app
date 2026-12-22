import { Body, Controller, Delete, Get, HttpCode, Injectable, Param, Post, Put } from '@nestjs/common'
import { z } from 'zod'
import { audit } from '../audit/audit.service.js'
import { type SchoolCtx, Who } from '../common/context.js'
import { Db, type Row, TODAY, type Tx } from '../common/db.js'
import { AppError, notFound } from '../common/errors.js'
import { Needs } from '../common/guard.js'
import { id, Valid } from '../common/validate.js'
import { notify, unnotify } from '../diary/notifications.js'
import { SettingsService } from '../settings/settings.service.js'
import { StudentsRepository } from '../students/students.repository.js'
import { arrivals, arrivedAt } from './run.js'
import { RIDES } from './transport.js'

const Start = z.object({ routeId: id, direction: z.enum(['morning', 'evening']) })
const place = { lat: z.number().min(-90).max(90), lng: z.number().min(-180).max(180), accuracy: z.number().min(0).max(1_000_000) }
const Position = z.object(place)
const Reached = z.object(place).partial()
const Missed = z.object({ missed: z.boolean() })
type Direction = 'morning' | 'evening'
type Fix = { lat?: number; lng?: number; accuracy?: number }

/** A phone's guess wider than this, in metres, is no use for telling stops apart. */
const TOO_VAGUE = 100
const now = `to_char(now() at time zone 'Asia/Kolkata', 'HH24:MI')::time`
const NAME = (t: string) => `trim(${t}.first_name || ' ' || ${t}.last_name)`

@Injectable()
export class TripsRepository {
  /** Each route with the bus and crew of today, after any change for the day. */
  today(q: Tx, routeId: string | null = null) {
    return q.rows(
      `select r.id, r.name, r.morning_at, r.evening_at, v.name as vehicle, v.plate, d.delay_minutes, coalesce(d.is_cancelled, false) as is_cancelled, coalesce(d.note, '') as note,
         c.driver_id, c.attendant_id, ${NAME('p')} as driver, u.phone as driver_phone, ${NAME('a')} as attendant,
         (select count(*)::int from stops s where s.route_id = r.id and not s.is_removed) as stops,
         coalesce((select jsonb_agg(jsonb_build_object('id', t.id, 'direction', t.direction, 'startedAt', t.started_at, 'endedAt', t.ended_at, 'reached', (select count(*) from trip_stops x where x.trip_id = t.id),
           'last', (select s.name from trip_stops x join stops s on s.id = x.stop_id where x.trip_id = t.id order by x.reached_at desc, x.how = 'passed' limit 1))) from trips t where t.route_id = r.id and t.date = ${TODAY}), '[]') as trips
       from routes r left join route_days d on d.route_id = r.id and d.date = ${TODAY} left join vehicles v on v.id = coalesce(d.vehicle_id, r.vehicle_id)
       cross join lateral (select coalesce(d.driver_id, v.driver_id) as driver_id, coalesce(d.attendant_id, v.attendant_id) as attendant_id) c
       left join staff p on p.id = c.driver_id left join users u on u.id = p.user_id left join staff a on a.id = c.attendant_id
       where $1::uuid is null or r.id = $1 order by r.name`,
      [routeId],
    )
  }
  /** Starting again after an end by mistake opens the same trip. */
  async start(q: Tx, ctx: SchoolCtx, r: Row, direction: Direction) {
    return (await q.one<{ id: string; is_new: boolean }>(
      `insert into trips (school_id, route_id, date, direction, vehicle, driver, started_by) values ($1, $2, ${TODAY}, $3, $4, $5, $6)
       on conflict (route_id, date, direction) do update set ended_at = null returning id, xmax = 0 as is_new`,
      [ctx.schoolId, r.id, direction, r.vehicle ?? '', r.driver ?? '', ctx.userId],
    ))!
  }
  learnStart(q: Tx, routeId: string, d: Direction) {
    return q.rows(`update routes set ${d}_at = coalesce(${d}_at, ${now}) where id = $1`, [routeId])
  }
  trip(q: Tx, id: string) {
    return q.one(`select t.*, r.name as route, t.date = ${TODAY} as is_today, case t.direction when 'morning' then r.morning_at else r.evening_at end as usual_start from trips t join routes r on r.id = t.route_id where t.id = $1 for update of t`, [id])
  }
  /** Stops in the order of this trip: the evening runs backwards. */
  stops(q: Tx, routeId: string, direction: Direction, tripId: string | null) {
    return q.rows(
      `select s.id, s.name, s.lat, s.lng, s.${direction}_at as usual, x.reached_at, x.how from stops s left join trip_stops x on x.stop_id = s.id and x.trip_id = $2
       where s.route_id = $1 and (not s.is_removed or x.trip_id is not null) order by s.position ${direction === 'morning' ? 'asc' : 'desc'}`,
      [routeId, tripId],
    )
  }
  /** Who is expected on this trip, with the phone to call and any leave notice. */
  riders(q: Tx, routeId: string, direction: Direction, tripId: string, date: string) {
    return q.rows(
      `select r.stop_id, c.id, ${NAME('c')} as name, t.name || ' ' || b.name as section, c.phone, exists (select 1 from leave_notices l where l.student_id = c.id and not l.cancelled and $3::date between l.from_date and l.to_date) as on_leave,
         exists (select 1 from trip_missed m where m.trip_id = $2 and m.student_id = c.id) as missed
       from riders r join stops s on s.id = r.stop_id and s.route_id = $1 join students c on c.id = r.student_id and c.exited_on is null left join enrolments e on e.student_id = c.id and $3::date between e.from_date and coalesce(e.to_date, 'infinity')
       left join batches b on b.id = e.batch_id left join standards t on t.id = b.standard_id
       where ${RIDES('r', '$3::date')} and r.mode in ('both', $4) order by lower(c.first_name), lower(c.last_name), c.id`,
      [routeId, tripId, date, direction === 'morning' ? 'pickup' : 'drop'],
    )
  }
  /** Marks a stop. The first good visit also saves its place and its usual time. */
  async reach(q: Tx, schoolId: string, tripId: string, stopId: string, d: Direction, how: string, at: { lat: number; lng: number } | null) {
    const s = (await q.one(`select lat, ${d}_at as usual from stops where id = $1 for update`, [stopId]))!
    const [place, time] = [s.lat === null && at !== null, s.usual === null && how !== 'passed']
    const done = await q.one('insert into trip_stops (school_id, trip_id, stop_id, how, learned_place, learned_time) values ($1, $2, $3, $4, $5, $6) on conflict do nothing returning stop_id', [schoolId, tripId, stopId, how, place, time])
    if (!done) return false
    if (place) await q.rows('update stops set lat = $2, lng = $3 where id = $1', [stopId, at!.lat, at!.lng])
    if (time) await q.rows(`update stops set ${d}_at = ${now} where id = $1`, [stopId])
    return true
  }
  async unreach(q: Tx, tripId: string, stopId: string, d: Direction) {
    const x = await q.one<{ learned_place: boolean; learned_time: boolean }>('delete from trip_stops where trip_id = $1 and stop_id = $2 returning learned_place, learned_time', [tripId, stopId])
    if (x?.learned_place) await q.rows('update stops set lat = null, lng = null where id = $1', [stopId])
    if (x?.learned_time) await q.rows(`update stops set ${d}_at = null where id = $1`, [stopId])
    return !!x
  }
  setMissed(q: Tx, schoolId: string, tripId: string, studentId: string, missed: boolean) {
    return missed ? q.rows('insert into trip_missed values ($1, $2, $3) on conflict do nothing', [schoolId, tripId, studentId]) : q.rows('delete from trip_missed where trip_id = $1 and student_id = $2', [tripId, studentId])
  }
  end(q: Tx, id: string) {
    return q.one('update trips set ended_at = now() where id = $1 and ended_at is null returning id', [id])
  }
  /** The stop a student uses today, or will use from a later day. */
  ride(q: Tx, studentId: string) {
    return q.one(
      `select r.mode, r.from_date, r.stop_id, s.name as stop, s.route_id, s.morning_at, s.evening_at, r.from_date > ${TODAY} as is_later from riders r join stops s on s.id = r.stop_id
       where r.student_id = $1 and (r.to_date is null or r.to_date >= ${TODAY}) order by r.from_date limit 1`,
      [studentId],
    )
  }
}

@Injectable()
export class TripsService {
  constructor(private db: Db, private repo: TripsRepository, private students: StudentsRepository, private settings: SettingsService) {}

  private isCrew = (ctx: SchoolCtx, r: Row) => ctx.staffId !== null && (r.driver_id === ctx.staffId || r.attendant_id === ctx.staffId)
  /** The transport manager plans routes and watches trips. Running one is for its crew, or an admin standing in. */
  private canRun = (ctx: SchoolCtx, r: Row) => ctx.roles.includes('admin') || this.isCrew(ctx, r)
  /** Drivers and attendants see only the bus they are on today. */
  private async route(q: Tx, ctx: SchoolCtx, id: string, run: boolean) {
    const [r] = await this.repo.today(q, id)
    if (!r || (ctx.access.transport === 'own' && !this.isCrew(ctx, r))) throw notFound('route')
    if (run && !this.canRun(ctx, r)) throw new AppError(403, 'NOT_ALLOWED', 'Your role can see trips but not run them.')
    return r
  }

  today(ctx: SchoolCtx) {
    return this.db.tx(ctx, async (q) => {
      const routes = await this.repo.today(q)
      return routes.filter((r) => ctx.access.transport !== 'own' || this.isCrew(ctx, r)).map(({ driver_id: _, attendant_id: __, ...r }) => ({ ...r, can_run: this.canRun(ctx, { ...r, driver_id: _, attendant_id: __ }) }))
    })
  }
  start(ctx: SchoolCtx, routeId: string, direction: Direction) {
    return this.db.tx(ctx, async (q) => {
      const r = await this.route(q, ctx, routeId, true)
      if (r.is_cancelled) throw new AppError(409, 'CANCELLED', 'The office cancelled this bus for today.')
      if (!r.stops) throw new AppError(409, 'NO_STOPS', 'This route has no stops yet.')
      const t = await this.repo.start(q, ctx, r, direction)
      if (t.is_new) {
        await this.repo.learnStart(q, routeId, direction)
        const date = await this.students.today(q)
        await this.tell(q, ctx, (await this.repo.riders(q, routeId, direction, t.id, date)).filter((s) => !s.on_leave), 'bus_start', t.id, (n) => `The ${direction} bus has started for ${n}.`)
      }
      await audit(q, ctx, t.is_new ? 'started' : 'opened again', 'bus trip', t.id, null, { route: r.name, direction, bus: r.vehicle, driver: r.driver })
      return { id: t.id }
    })
  }
  private async tell(q: Tx, ctx: SchoolCtx, riders: Row[], type: string, ref: string, body: (name: string) => string) {
    const parents = Map.groupBy(await this.students.parentsOf(q, riders.map((r) => r.id)), (p) => p.student_id)
    for (const r of riders) if (parents.has(r.id)) await notify(q, ctx.schoolId, parents.get(r.id)!.map((p) => p.user_id), type, `${ref}/${r.id}`, body(r.name), `/my/bus?child=${r.id}`)
  }

  private async trip(q: Tx, ctx: SchoolCtx, id: string, run: boolean) {
    const t = await this.repo.trip(q, id)
    if (!t || !t.is_today) throw notFound('trip')
    await this.route(q, ctx, t.route_id, run)
    if (run && t.ended_at) throw new AppError(409, 'TRIP_OVER', 'This trip has ended.')
    return t
  }
  get(ctx: SchoolCtx, id: string) {
    return this.db.tx(ctx, async (q) => {
      const t = await this.trip(q, ctx, id, false)
      const riders = await this.repo.riders(q, t.route_id, t.direction, id, t.date)
      const r = await this.route(q, ctx, t.route_id, false)
      const canRun = this.canRun(ctx, r)
      return {
        id, route: t.route, routeId: t.route_id, direction: t.direction, vehicle: t.vehicle, startedAt: t.started_at, endedAt: t.ended_at, canRun, isCrew: this.isCrew(ctx, r),
        stops: (await this.progress(q, t)).map((s) => ({ ...s, riders: riders.filter((r) => r.stop_id === s.id).map(({ stop_id: _, phone, ...r }) => (canRun ? { ...r, phone } : r)) })),
      }
    })
  }
  private async progress(q: Tx, t: Row) {
    const stops = await this.repo.stops(q, t.route_id, t.direction, t.id)
    const eta = t.ended_at ? [] : arrivals(stops.map((s) => ({ usual: s.usual, reachedAt: s.reached_at && s.reached_at.getTime() })), { usual: t.usual_start, at: t.started_at.getTime() }, Date.now())
    return stops.map((s, i) => ({ id: s.id as string, name: s.name as string, usual: s.usual, reachedAt: s.reached_at, how: s.how, hasPlace: s.lat !== null, eta: eta[i] ? new Date(eta[i]!).toISOString() : null }))
  }

  /** Called every few seconds by the driver's phone. The place is only compared with the next stops and never saved. */
  position(ctx: SchoolCtx, id: string, p: z.infer<typeof Position>) {
    return this.db.tx(ctx, async (q) => {
      const t = await this.trip(q, ctx, id, true)
      if (p.accuracy > TOO_VAGUE) return { reached: [] }
      const stops = await this.repo.stops(q, t.route_id, t.direction, id)
      const i = arrivedAt(p, stops.map((s) => ({ lat: s.lat, lng: s.lng, reached: !!s.reached_at })), (await this.settings.values(q)).stopRadius)
      if (i < 0) return { reached: [] }
      // A stop just before that was not noticed has been passed.
      const skipped = i > 0 && !stops[i - 1]!.reached_at ? [stops[i - 1]!] : []
      for (const s of skipped) await this.repo.reach(q, ctx.schoolId, id, s.id, t.direction, 'passed', null)
      await this.repo.reach(q, ctx.schoolId, id, stops[i]!.id, t.direction, 'gps', null)
      await audit(q, ctx, 'reached', 'bus stop', stops[i]!.id, null, { route: t.route, direction: t.direction, stop: stops[i]!.name, by: 'phone', ...(skipped.length && { passed: skipped[0]!.name }) })
      await this.tellNext(q, ctx, t, stops, i)
      return { reached: [...skipped, stops[i]!].map((s) => s.name) }
    })
  }
  /** The driver taps "Reached": on the first run, when there is no signal, or on a phone that shares no place. */
  reach(ctx: SchoolCtx, id: string, stopId: string, p: Fix) {
    return this.db.tx(ctx, async (q) => {
      const t = await this.trip(q, ctx, id, true)
      const stops = await this.repo.stops(q, t.route_id, t.direction, id)
      const i = stops.findIndex((s) => s.id === stopId)
      if (i < 0) throw notFound('stop')
      const at = p.lat !== undefined && p.lng !== undefined && p.accuracy !== undefined && p.accuracy <= TOO_VAGUE ? { lat: p.lat, lng: p.lng } : null
      if (!(await this.repo.reach(q, ctx.schoolId, id, stopId, t.direction, 'hand', at))) return
      await audit(q, ctx, 'reached', 'bus stop', stopId, null, { route: t.route, direction: t.direction, stop: stops[i]!.name, by: 'hand' })
      await this.tellNext(q, ctx, t, stops, i)
    })
  }
  private async tellNext(q: Tx, ctx: SchoolCtx, t: Row, stops: Row[], i: number) {
    const next = stops[i + 1]
    if (!next || next.reached_at) return
    const riders = (await this.repo.riders(q, t.route_id, t.direction, t.id, t.date)).filter((r) => r.stop_id === next.id && !r.on_leave && !r.missed)
    await this.tell(q, ctx, riders, 'bus_near', t.id, (n) => `The bus is on its way to ${next.name}, the next stop, for ${n}.`)
  }
  unreach(ctx: SchoolCtx, id: string, stopId: string) {
    return this.db.tx(ctx, async (q) => {
      const t = await this.trip(q, ctx, id, true)
      const stop = (await this.repo.stops(q, t.route_id, t.direction, id)).find((s) => s.id === stopId)
      if (!stop || !(await this.repo.unreach(q, id, stopId, t.direction))) throw notFound('stop')
      await audit(q, ctx, 'undid reached', 'bus stop', stopId, null, { route: t.route, direction: t.direction, stop: stop.name })
    })
  }
  missed(ctx: SchoolCtx, id: string, studentId: string, missed: boolean) {
    return this.db.tx(ctx, async (q) => {
      const t = await this.trip(q, ctx, id, true)
      const s = (await this.repo.riders(q, t.route_id, t.direction, id, t.date)).find((r) => r.id === studentId)
      if (!s) throw notFound('student')
      if (s.missed === missed) return
      await this.repo.setMissed(q, ctx.schoolId, id, studentId, missed)
      if (missed) await this.tell(q, ctx, [s], 'bus_missed', id, (n) => `${n} did not get on the ${t.direction} bus.`)
      else await unnotify(q, 'bus_missed', [`${id}/${studentId}`])
      await audit(q, ctx, missed ? 'marked missed' : 'undid missed', 'bus rider', studentId, null, { name: s.name, route: t.route, direction: t.direction })
    })
  }
  end(ctx: SchoolCtx, id: string) {
    return this.db.tx(ctx, async (q) => {
      const t = await this.trip(q, ctx, id, true)
      await this.repo.end(q, id)
      await audit(q, ctx, 'ended', 'bus trip', id, null, { route: t.route, direction: t.direction })
    })
  }

  /** What a parent sees: progress by stop, never the bus's place on a map or who else is on it. */
  async forStudent(q: Tx, studentId: string) {
    const ride = await this.repo.ride(q, studentId)
    if (!ride) return null
    const [r] = await this.repo.today(q, ride.route_id)
    const trips = await Promise.all((['morning', 'evening'] as const).filter((d) => ride.mode === 'both' || (ride.mode === 'pickup') === (d === 'morning')).map(async (direction) => {
      const row = r!.trips.find((t: Row) => t.direction === direction)
      const t = row && (await this.repo.trip(q, row.id))
      return {
        direction, usual: ride[`${direction}_at`] as string | null, startedAt: t?.started_at ?? null, endedAt: t?.ended_at ?? null,
        missed: !!t && (await this.repo.riders(q, ride.route_id, direction, t.id, t.date)).some((x) => x.id === studentId && x.missed),
        stops: t ? (await this.progress(q, t)).map(({ id, name, reachedAt, eta }) => ({ name, reachedAt, eta, isMine: id === ride.stop_id })) : [],
      }
    }))
    const showPhone = (await this.settings.values(q)).callDriver === 'yes'
    return {
      route: r!.name, stop: ride.stop, mode: ride.mode, from: ride.is_later ? ride.from_date : null, vehicle: r!.vehicle, plate: r!.plate, driver: r!.driver, driverPhone: showPhone ? r!.driver_phone : null,
      delayMinutes: r!.delay_minutes ?? 0, isCancelled: r!.is_cancelled, note: r!.note, trips,
    }
  }
}

@Controller('trips')
export class TripsController {
  constructor(private service: TripsService) {}
  @Get() @Needs('transport', 'own')
  today(@Who() ctx: SchoolCtx) {
    return this.service.today(ctx)
  }
  @Post() @Needs('transport', 'own')
  start(@Who() ctx: SchoolCtx, @Body(new Valid(Start)) b: z.infer<typeof Start>) {
    return this.service.start(ctx, b.routeId, b.direction)
  }
  @Get(':id') @Needs('transport', 'own')
  get(@Who() ctx: SchoolCtx, @Param('id') tripId: string) {
    return this.service.get(ctx, tripId)
  }
  @Post(':id/position') @Needs('transport', 'own')
  position(@Who() ctx: SchoolCtx, @Param('id') tripId: string, @Body(new Valid(Position)) p: z.infer<typeof Position>) {
    return this.service.position(ctx, tripId, p)
  }
  @Post(':id/stops/:stopId') @HttpCode(204) @Needs('transport', 'own')
  async reach(@Who() ctx: SchoolCtx, @Param('id') tripId: string, @Param('stopId') stopId: string, @Body(new Valid(Reached)) p: z.infer<typeof Reached>) {
    await this.service.reach(ctx, tripId, stopId, p)
  }
  @Delete(':id/stops/:stopId') @HttpCode(204) @Needs('transport', 'own')
  async unreach(@Who() ctx: SchoolCtx, @Param('id') tripId: string, @Param('stopId') stopId: string) {
    await this.service.unreach(ctx, tripId, stopId)
  }
  @Put(':id/missed/:studentId') @HttpCode(204) @Needs('transport', 'own')
  async missed(@Who() ctx: SchoolCtx, @Param('id') tripId: string, @Param('studentId') studentId: string, @Body(new Valid(Missed)) b: z.infer<typeof Missed>) {
    await this.service.missed(ctx, tripId, studentId, b.missed)
  }
  @Post(':id/end') @HttpCode(204) @Needs('transport', 'own')
  async end(@Who() ctx: SchoolCtx, @Param('id') tripId: string) {
    await this.service.end(ctx, tripId)
  }
}
