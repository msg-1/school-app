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
  /** Each route twice, for the morning and the evening, with its bus and crew of today after any change. */
  today(q: Tx, routeId: string | null = null) {
    return q.rows(
      `select r.id, r.name, w.direction, case w.direction when 'morning' then r.morning_at else r.evening_at end as usual, v.name as vehicle, v.plate, v.capacity, coalesce(d.delay_minutes, 0) as delay_minutes, coalesce(d.is_cancelled, false) as is_cancelled,
         coalesce(d.note, '') as note, c.driver_id, c.attendant_id, ${NAME('p')} as driver, u.phone as driver_phone, ${NAME('a')} as attendant,
         (select count(*)::int from stops s where s.route_id = r.id and not s.is_removed) as stops,
         (select count(*)::int from rides i join stops s on s.id = i.stop_id where s.route_id = r.id and i.direction = w.direction and ${RIDES('i', TODAY)}) as riders,
         (select jsonb_build_object('id', t.id, 'startedAt', t.started_at, 'endedAt', t.ended_at, 'reached', (select count(*) from trip_stops x where x.trip_id = t.id),
           'last', (select s.name from trip_stops x join stops s on s.id = x.stop_id where x.trip_id = t.id order by x.reached_at desc, x.how = 'passed' limit 1)) from trips t where t.route_id = r.id and t.date = ${TODAY} and t.direction = w.direction) as trip
       from routes r cross join (values ('morning'), ('evening')) w (direction) left join route_days d on d.route_id = r.id and d.date = ${TODAY} and d.direction = w.direction left join vehicles v on v.id = coalesce(d.vehicle_id, r.vehicle_id)
       left join vehicles w0 on w0.id = r.vehicle_id
       cross join lateral (select coalesce(d.driver_id, v.driver_id, w0.driver_id) as driver_id, coalesce(d.attendant_id, v.attendant_id, w0.attendant_id) as attendant_id) c
       left join staff p on p.id = c.driver_id left join users u on u.id = p.user_id left join staff a on a.id = c.attendant_id
       where ($1::uuid is null or r.id = $1) and r.runs in ('both', w.direction) order by r.name, w.direction desc`,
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
  trip(q: Tx, id: string, hold = true) {
    return q.one(`select t.*, r.name as route, t.date = ${TODAY} as is_today, case t.direction when 'morning' then r.morning_at else r.evening_at end as usual_start from trips t join routes r on r.id = t.route_id where t.id = $1 ${hold ? 'for update of t' : ''}`, [id])
  }
  /** Stops in the order of this trip: the evening runs backwards. */
  stops(q: Tx, routeId: string, direction: Direction, tripId: string | null) {
    return q.rows(
      `select s.id, s.name, s.lat, s.lng, s.radius_m as radius, s.${direction}_at as usual, x.reached_at, x.how from stops s left join trip_stops x on x.stop_id = s.id and x.trip_id = $2
       where s.route_id = $1 and (not s.is_removed or x.trip_id is not null) order by s.position ${direction === 'morning' ? 'asc' : 'desc'}`,
      [routeId, tripId],
    )
  }
  /** Who is expected on this trip, with the phone to call and any leave notice. */
  riders(q: Tx, routeId: string, direction: Direction, tripId: string, date: string) {
    return q.rows(
      `select r.stop_id, c.id, ${NAME('c')} as name, t.name || ' ' || b.name as section, c.phone, exists (select 1 from leave_notices l where l.student_id = c.id and not l.cancelled and $3::date between l.from_date and l.to_date) as on_leave,
         exists (select 1 from trip_missed m where m.trip_id = $2 and m.student_id = c.id) as missed
       from rides r join stops s on s.id = r.stop_id and s.route_id = $1 join students c on c.id = r.student_id and c.exited_on is null left join enrolments e on e.student_id = c.id and $3::date between e.from_date and coalesce(e.to_date, 'infinity')
       left join batches b on b.id = e.batch_id left join standards t on t.id = b.standard_id
       where ${RIDES('r', '$3::date')} and r.direction = $4 order by lower(c.first_name), lower(c.last_name), c.id`,
      [routeId, tripId, date, direction],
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
    // The stops before it were marked as passed by the same tap, at the same moment.
    await q.rows(`delete from trip_stops p using trip_stops x where x.trip_id = $1 and x.stop_id = $2 and p.trip_id = x.trip_id and p.stop_id <> x.stop_id and p.how = 'passed' and p.reached_at = x.reached_at`, [tripId, stopId])
    const x = await q.one<{ learned_place: boolean; learned_time: boolean }>('delete from trip_stops where trip_id = $1 and stop_id = $2 returning learned_place, learned_time', [tripId, stopId])
    if (x?.learned_place) await q.rows('update stops set lat = null, lng = null where id = $1', [stopId])
    if (x?.learned_time) await q.rows(`update stops set ${d}_at = null where id = $1`, [stopId])
    return !!x
  }
  setMissed(q: Tx, schoolId: string, tripId: string, studentId: string, missed: boolean) {
    return missed ? q.rows('insert into trip_missed values ($1, $2, $3) on conflict do nothing', [schoolId, tripId, studentId]) : q.rows('delete from trip_missed where trip_id = $1 and student_id = $2', [tripId, studentId])
  }
  /** Only the start button was wrong: nothing happened on this trip. */
  startedWrongly(q: Tx, id: string) {
    return q.one(`select 1 from trips t where id = $1 and started_at > now() - interval '10 minutes' and not exists (select 1 from trip_stops x where x.trip_id = t.id) and not exists (select 1 from trip_missed m where m.trip_id = t.id)`, [id])
  }
  async forget(q: Tx, t: Row) {
    // The usual start was learned from this trip only when it is the same minute.
    await q.rows(`update routes set ${t.direction}_at = null where id = $1 and ${t.direction}_at = to_char($2::timestamptz at time zone 'Asia/Kolkata', 'HH24:MI')::time`, [t.route_id, t.started_at])
    await q.rows(`delete from notifications where school_id = current_school() and type = 'bus_start' and ref like $1 || '/%'`, [t.id])
    await q.rows('delete from trips where id = $1', [t.id])
  }
  /** A bus cannot run both ways at once, so a trip nobody ended is over when the other way starts. */
  endOther(q: Tx, routeId: string, direction: Direction) {
    return q.rows(`update trips set ended_at = now() where route_id = $1 and date = ${TODAY} and direction <> $2 and ended_at is null`, [routeId, direction])
  }
  end(q: Tx, id: string) {
    return q.one('update trips set ended_at = now() where id = $1 and ended_at is null returning id', [id])
  }
  /** Each way a student rides today, or will ride from a later day, with its stop. */
  rides(q: Tx, studentId: string) {
    return q.rows(
      `select r.direction, r.from_date, r.stop_id, s.name as stop, s.route_id, case r.direction when 'morning' then s.morning_at else s.evening_at end as usual, r.from_date > ${TODAY} as is_later from rides r join stops s on s.id = r.stop_id
       where r.id = (select id from riders where student_id = $1 and (to_date is null or to_date >= ${TODAY}) order by from_date limit 1) order by r.direction desc`,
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
  private async route(q: Tx, ctx: SchoolCtx, id: string, direction: Direction, run: boolean) {
    const r = (await this.repo.today(q, id)).find((x) => x.direction === direction)
    if (!r || (ctx.access.transport === 'own' && !this.isCrew(ctx, r))) throw notFound('route')
    if (run && !this.canRun(ctx, r)) throw new AppError(403, 'NOT_ALLOWED', 'Your role can see trips but not run them.')
    return r
  }

  today(ctx: SchoolCtx) {
    return this.db.tx(ctx, async (q) => {
      const mine = (await this.repo.today(q)).filter((r) => ctx.access.transport !== 'own' || this.isCrew(ctx, r))
      return [...Map.groupBy(mine, (r) => r.id)].map(([id, list]) => ({
        id, name: list[0]!.name, stops: list[0]!.stops, ways: list.map((r) => { const { id: _, name: __, stops: ___, driver_id: ____, attendant_id: _____, ...way } = r; return { ...way, can_run: this.canRun(ctx, r) } }),
      }))
    })
  }
  start(ctx: SchoolCtx, routeId: string, direction: Direction) {
    return this.db.tx(ctx, async (q) => {
      const r = await this.route(q, ctx, routeId, direction, true)
      if (r.is_cancelled) throw new AppError(409, 'CANCELLED', `The office cancelled the ${direction} bus for today.`)
      if (!r.stops) throw new AppError(409, 'NO_STOPS', 'This route has no stops yet.')
      await q.rows('select id from routes where id = $1 for update', [routeId])
      await this.repo.endOther(q, routeId, direction)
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
    const parents = Map.groupBy(await this.students.familyOf(q, riders.map((r) => r.id)), (p) => p.student_id)
    for (const r of riders) if (parents.has(r.id)) await notify(q, ctx.schoolId, parents.get(r.id)!.map((p) => p.user_id), type, `${ref}/${r.id}`, body(r.name), `/my/bus?child=${r.id}`)
  }

  private async trip(q: Tx, ctx: SchoolCtx, id: string, run: boolean, over = false) {
    const t = await this.repo.trip(q, id)
    if (!t || !t.is_today) throw notFound('trip')
    await this.route(q, ctx, t.route_id, t.direction, run)
    if (run && t.ended_at && !over) throw new AppError(409, 'TRIP_OVER', 'This trip has ended.')
    return t
  }
  get(ctx: SchoolCtx, id: string) {
    return this.db.tx(ctx, async (q) => {
      const t = await this.trip(q, ctx, id, false)
      const riders = await this.repo.riders(q, t.route_id, t.direction, id, t.date)
      const r = await this.route(q, ctx, t.route_id, t.direction, false)
      const canRun = this.canRun(ctx, r)
      return {
        id, route: t.route, routeId: t.route_id, direction: t.direction, vehicle: t.vehicle, startedAt: t.started_at, endedAt: t.ended_at, canRun, isCrew: this.isCrew(ctx, r), is_cancelled: r.is_cancelled, delay_minutes: r.delay_minutes, note: r.note,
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
      const i = arrivedAt(p, stops.map((s) => ({ lat: s.lat, lng: s.lng, radius: s.radius, reached: !!s.reached_at })), (await this.settings.values(q)).stopRadius)
      if (i < 0) return { reached: [] }
      // Undone a moment ago while the bus still stands there: the driver knows better than the phone.
      if (await q.one(`select 1 from audit_log where entity = 'bus stop' and entity_id = $1 and action = 'undid reached' and created_at > greatest($2, now() - interval '3 minutes')`, [stops[i]!.id, t.started_at])) return { reached: [] }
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
      const skipped = stops.slice(0, i).filter((s) => !s.reached_at)
      for (const s of skipped) await this.repo.reach(q, ctx.schoolId, id, s.id, t.direction, 'passed', null)
      await audit(q, ctx, 'reached', 'bus stop', stopId, null, { route: t.route, direction: t.direction, stop: stops[i]!.name, by: 'hand', ...(skipped.length && { passed: skipped.map((s) => s.name).join(', ') }) })
      await this.tellNext(q, ctx, t, stops, i)
    })
  }
  private async tellNext(q: Tx, ctx: SchoolCtx, t: Row, stops: Row[], i: number) {
    const next = stops[i + 1]
    if (!next || stops.slice(i + 1).some((s) => s.reached_at)) return
    const riders = (await this.repo.riders(q, t.route_id, t.direction, t.id, t.date)).filter((r) => r.stop_id === next.id && !r.on_leave && !r.missed)
    await this.tell(q, ctx, riders, 'bus_near', t.id, (n) => `The bus is on its way to ${next.name}, the next stop, for ${n}.`)
  }
  unreach(ctx: SchoolCtx, id: string, stopId: string) {
    return this.db.tx(ctx, async (q) => {
      const t = await this.trip(q, ctx, id, true)
      const stops = await this.repo.stops(q, t.route_id, t.direction, id)
      const i = stops.findIndex((s) => s.id === stopId)
      const stop = stops[i]
      if (!stop) throw notFound('stop')
      // The attendant undid it a moment ago.
      if (!(await this.repo.unreach(q, id, stopId, t.direction))) return
      // The bus is not on its way to the next stop after all.
      if (stops[i + 1] && !stops[i + 1]!.reached_at) await unnotify(q, 'bus_near', (await this.repo.riders(q, t.route_id, t.direction, id, t.date)).filter((r) => r.stop_id === stops[i + 1]!.id).map((r) => `${id}/${r.id}`))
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
      // Ended before, and taken back as a wrong start.
      if (await q.one(`select 1 from audit_log where entity_id = $1 and action = 'started by mistake' and user_id = $2`, [id, ctx.userId])) return { undone: true }
      const t = await this.trip(q, ctx, id, true, true)
      // Sent again because the first answer was lost.
      if (t.ended_at) return { undone: false }
      const undone = !!(await this.repo.startedWrongly(q, id))
      if (undone) await this.repo.forget(q, t)
      else await this.repo.end(q, id)
      await audit(q, ctx, undone ? 'started by mistake' : 'ended', 'bus trip', id, null, { route: t.route, direction: t.direction })
      return { undone }
    })
  }

  /** What a parent sees: progress by stop, never the bus's place on a map or who else is on it. */
  async forStudent(q: Tx, studentId: string, forParent: boolean) {
    const rides = await this.repo.rides(q, studentId)
    if (!rides.length) return null
    const showPhone = forParent && (await this.settings.values(q)).callDriver === 'yes'
    const ways = await Promise.all(rides.map(async (ride) => {
      const r = (await this.repo.today(q, ride.route_id)).find((x) => x.direction === ride.direction)!
      const t = r.trip && (await this.repo.trip(q, r.trip.id, false))
      return {
        direction: ride.direction as Direction, route: r.name, stop: ride.stop, usual: ride.usual as string | null, vehicle: r.vehicle, plate: r.plate, driver: r.driver, driverPhone: showPhone ? r.driver_phone : null,
        delayMinutes: r.delay_minutes, isCancelled: r.is_cancelled, note: r.note, startedAt: t?.started_at ?? null, endedAt: t?.ended_at ?? null,
        missed: !!t && (await this.repo.riders(q, ride.route_id, ride.direction, t.id, t.date)).some((x) => x.id === studentId && x.missed),
        stops: t ? (await this.progress(q, t)).map(({ id, name, reachedAt, how, eta }) => ({ name, reachedAt, how, eta, isMine: id === ride.stop_id })) : [],
      }
    }))
    return { from: rides[0]!.is_later ? rides[0]!.from_date : null, ways }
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
  @Post(':id/end') @Needs('transport', 'own')
  end(@Who() ctx: SchoolCtx, @Param('id') tripId: string) {
    return this.service.end(ctx, tripId)
  }
}
