import { Body, Controller, Delete, Get, HttpCode, Injectable, Param, Post, Put, Query } from '@nestjs/common'
import { randomUUID } from 'node:crypto'
import { z } from 'zod'
import { nice } from '../attendance/attendance.service.js'
import { audit } from '../audit/audit.service.js'
import { type SchoolCtx, Who } from '../common/context.js'
import { Db, TODAY, type Tx } from '../common/db.js'
import { AppError, notFound } from '../common/errors.js'
import { Needs } from '../common/guard.js'
import { rupees } from '../common/money.js'
import { date, id, optionalText, text, Valid } from '../common/validate.js'
import { notify, notifyFamilies, type Reader } from '../diary/notifications.js'
import { FeesService } from '../fees/fees.service.js'
import { SettingsService } from '../settings/settings.service.js'
import { FAMILY, SITS, StudentsRepository } from '../students/students.repository.js'

const someone = id.nullish().transform((v) => v ?? null)
const time = z.union([z.literal(''), z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Enter a time.')]).nullish().transform((v) => v || null)
const fee = z.int('Enter an amount.').min(0, 'Enter 0 or more.').max(1_000_000_000, 'Enter a smaller amount.')
const until = z.union([z.literal(''), date]).nullish().transform((v) => v || null)
const WAYS = ['morning', 'evening'] as const
const trip = z.enum(['both', ...WAYS]).default('both')
const waysOf = (t: z.infer<typeof trip>) => (t === 'both' ? [...WAYS] : [t])
/** Two numbers as Google Maps copies them. Empty forgets the place. Left out keeps what is saved. */
const place = z.string().trim().transform((v, c) => {
  if (!v) return null
  const [lat, lng] = /^(-?\d{1,2}(?:\.\d+)?)\s*,\s*(-?\d{1,3}(?:\.\d+)?)$/.exec(v)?.slice(1).map(Number) ?? []
  if (lat !== undefined && lng !== undefined && Math.abs(lat) <= 90 && Math.abs(lng) <= 180) return { lat, lng }
  c.addIssue({ code: 'custom', message: 'Enter two numbers with a comma between them, such as 17.4401, 78.3489.' })
  return z.NEVER
}).optional()
const radius = z.int('Enter the metres.').min(30, 'Enter 30 or more.').max(1000, 'Enter 1000 or less.').nullish().transform((v) => v ?? null)
const Vehicle = z.object({ name: text('a name for the bus', 40), plate: optionalText(20), capacity: z.int('Enter how many seats it has.').min(1, 'Enter how many seats it has.').max(200, 'Enter 200 or less.'), driverId: someone, attendantId: someone, insuranceUntil: until, fitnessUntil: until, pollutionUntil: until })
const Route = z.object({ name: text('a name for the route', 60), vehicleId: someone, runs: trip, morningAt: time, eveningAt: time })
const Stop = z.object({ name: text('a name for the stop', 80), monthlyPaise: fee, oneWayPaise: fee, morningAt: time, eveningAt: time, place, radiusM: radius })
const Order = z.object({ ids: z.array(id).max(100) })
const Ride = z.object({ stopId: someone, dropStopId: someone, mode: z.enum(['both', 'pickup', 'drop']).default('both'), from: date })
const Day = z.object({ date, trip, vehicleId: someone, driverId: someone, attendantId: someone, delayMinutes: z.int('Enter the minutes.').min(0, 'Enter 0 or more.').max(600, 'Enter 600 or less.').default(0), isCancelled: z.boolean().default(false), note: optionalText(150) })
const OneTrip = z.object({ trip })
const Find = z.object({ find: z.string().trim().min(1).max(60) })
type VehicleInput = z.infer<typeof Vehicle>
type RouteInput = z.infer<typeof Route>
type StopInput = z.infer<typeof Stop>
type DayInput = z.infer<typeof Day>

const placed = (s: StopInput) => ({ radius: s.radiusM, ...(s.place !== undefined && { place: s.place ? `${s.place.lat}, ${s.place.lng}` : 'forgotten' }) })
const only = (t: string) => (t === 'both' ? '' : `, ${t} bus`)
const NAME = (t: string) => `trim(${t}.first_name || ' ' || ${t}.last_name)`
/** Riding on the day $n. */
export const RIDES = (r: string, day: string) => `${r}.from_date <= ${day} and (${r}.to_date is null or ${r}.to_date >= ${day})`

@Injectable()
export class TransportRepository {
  vehicles(q: Tx) {
    return q.rows(
      `select v.id, v.name, v.plate, v.capacity, v.driver_id, v.attendant_id, v.insurance_until, v.fitness_until, v.pollution_until, least(v.insurance_until, v.fitness_until, v.pollution_until) < ${TODAY} + 30 as papers_due, u.phone as driver_phone, ${NAME('d')} as driver, ${NAME('a')} as attendant, (select string_agg(r.name, ', ' order by r.name) from routes r where r.vehicle_id = v.id) as routes
       from vehicles v left join staff d on d.id = v.driver_id left join users u on u.id = d.user_id left join staff a on a.id = v.attendant_id order by v.name`,
    )
  }
  vehicle(q: Tx, id: string) {
    return q.one('select * from vehicles where id = $1', [id])
  }
  async addVehicle(q: Tx, schoolId: string, v: VehicleInput) {
    return (await q.one<{ id: string }>('insert into vehicles (school_id, name, plate, capacity, driver_id, attendant_id, insurance_until, fitness_until, pollution_until) values ($1, $2, $3, $4, $5, $6, $7, $8, $9) returning id', [schoolId, v.name, v.plate, v.capacity, v.driverId, v.attendantId, v.insuranceUntil, v.fitnessUntil, v.pollutionUntil]))!.id
  }
  updateVehicle(q: Tx, id: string, v: VehicleInput) {
    return q.rows('update vehicles set name = $2, plate = $3, capacity = $4, driver_id = $5, attendant_id = $6, insurance_until = $7, fitness_until = $8, pollution_until = $9 where id = $1', [id, v.name, v.plate, v.capacity, v.driverId, v.attendantId, v.insuranceUntil, v.fitnessUntil, v.pollutionUntil])
  }
  crew(q: Tx) {
    return q.rows(`select s.id, ${NAME('s')} as name, u.phone, array_agg(r.role::text) as roles from staff s join users u on u.id = s.user_id join staff_roles r on r.staff_id = s.id and r.role in ('driver', 'attendant') where s.is_active group by s.id, u.phone order by 2`)
  }
  /** Checks a driver or attendant, and holds the school so they cannot be switched off at the same moment. */
  async isCrew(q: Tx, id: string, role: string) {
    await q.rows('select id from schools for share')
    return q.one('select s.id from staff s join staff_roles r on r.staff_id = s.id and r.role = $2 where s.id = $1 and s.is_active', [id, role])
  }

  /** Riders are counted each way, because a bus can be full in the morning only. */
  routes(q: Tx, id: string | null = null) {
    return q.rows(
      `select r.id, r.name, r.vehicle_id, r.runs, r.morning_at, r.evening_at, v.name as vehicle, v.capacity, ${NAME('d')} as driver,
         k.stops, k.places, coalesce(n.morning, 0)::int as morning, coalesce(n.evening, 0)::int as evening
       from routes r left join vehicles v on v.id = r.vehicle_id left join staff d on d.id = v.driver_id
       cross join lateral (select count(*)::int as stops, count(s.lat)::int as places from stops s where s.route_id = r.id and not s.is_removed) k
       left join lateral (select count(distinct i.student_id) filter (where i.direction = 'morning') as morning, count(distinct i.student_id) filter (where i.direction = 'evening') as evening from rides i join stops s on s.id = i.stop_id where s.route_id = r.id and (i.to_date is null or i.to_date >= ${TODAY})) n on true
       where $1::uuid is null or r.id = $1 order by r.name`,
      [id],
    )
  }
  async addRoute(q: Tx, schoolId: string, r: RouteInput) {
    return (await q.one<{ id: string }>('insert into routes (school_id, name, vehicle_id, morning_at, evening_at, runs) values ($1, $2, $3, $4, $5, $6) returning id', [schoolId, r.name, r.vehicleId, r.morningAt, r.eveningAt, r.runs]))!.id
  }
  updateRoute(q: Tx, id: string, r: RouteInput) {
    return q.rows('update routes set name = $2, vehicle_id = $3, morning_at = $4, evening_at = $5, runs = $6 where id = $1', [id, r.name, r.vehicleId, r.morningAt, r.eveningAt, r.runs])
  }
  /** Which ways the route runs, held so that it cannot change while a student is put on it. */
  async runs(q: Tx, id: string) {
    return (await q.one<{ runs: z.infer<typeof trip> }>('select runs from routes where id = $1 for share', [id]))!.runs
  }
  async ridersOn(q: Tx, routeId: string, way: string) {
    return (await q.one<{ n: number }>(`select count(distinct i.student_id)::int as n from rides i join stops s on s.id = i.stop_id where s.route_id = $1 and i.direction = $2 and (i.to_date is null or i.to_date >= ${TODAY})`, [routeId, way]))!.n
  }
  dropDays(q: Tx, routeId: string, way: string) {
    return q.rows(`delete from route_days where route_id = $1 and direction = $2 and date >= ${TODAY}`, [routeId, way])
  }
  async removeRoute(q: Tx, id: string) {
    await q.rows('delete from stops where route_id = $1', [id])
    await q.rows('delete from routes where id = $1', [id])
  }
  lockRoute(q: Tx, id: string) {
    return q.one('select id from routes where id = $1 for update', [id])
  }

  stops(q: Tx, routeId: string) {
    return q.rows(
      `select s.id, s.name, s.monthly_paise, s.one_way_paise, s.morning_at, s.evening_at, s.lat, s.lng, s.radius_m from stops s where s.route_id = $1 and not s.is_removed order by s.position`,
      [routeId],
    )
  }
  stop(q: Tx, id: string) {
    return q.one('select s.*, r.name as route from stops s join routes r on r.id = s.route_id where s.id = $1 and not s.is_removed', [id])
  }
  async addStop(q: Tx, schoolId: string, routeId: string, s: StopInput) {
    return (await q.one<{ id: string }>(
      `insert into stops (school_id, route_id, position, name, monthly_paise, one_way_paise, morning_at, evening_at, lat, lng, radius_m)
       select $1, $2, coalesce(max(position), 0) + 1, $3, $4, $5, $6, $7, $8, $9, $10 from stops where route_id = $2 returning id`,
      [schoolId, routeId, s.name, s.monthlyPaise, s.oneWayPaise, s.morningAt, s.eveningAt, s.place?.lat ?? null, s.place?.lng ?? null, s.radiusM],
    ))!.id
  }
  async updateStop(q: Tx, id: string, s: StopInput) {
    // So that a driver's Undo does not take away a time the office typed.
    await q.rows(`update trip_stops x set learned_time = false from trips t, stops s where t.id = x.trip_id and s.id = x.stop_id and x.stop_id = $1 and x.learned_time
      and case t.direction when 'morning' then s.morning_at is distinct from $2::time else s.evening_at is distinct from $3::time end`, [id, s.morningAt, s.eveningAt])
    await q.rows('update stops set name = $2, monthly_paise = $3, one_way_paise = $4, morning_at = $5, evening_at = $6, radius_m = $7 where id = $1', [id, s.name, s.monthlyPaise, s.oneWayPaise, s.morningAt, s.eveningAt, s.radiusM])
    if (s.place === undefined) return
    await q.rows('update stops set lat = $2, lng = $3 where id = $1', [id, s.place?.lat ?? null, s.place?.lng ?? null])
    // So that a driver's Undo does not take away a place the office typed.
    await q.rows('update trip_stops set learned_place = false where stop_id = $1 and learned_place', [id])
  }
  removeStop(q: Tx, id: string) {
    return q.rows('update stops set is_removed = true where id = $1', [id])
  }
  setOrder(q: Tx, ids: string[]) {
    return q.rows('update stops s set position = x.n from unnest($1::uuid[]) with ordinality as x (id, n) where s.id = x.id', [ids])
  }
  /** The usual times no longer fit once the stops change. Saved places still do. */
  async clearTimes(q: Tx, routeId: string) {
    await q.rows('update stops set morning_at = null, evening_at = null where route_id = $1', [routeId])
    await q.rows('update routes set morning_at = null, evening_at = null where id = $1', [routeId])
  }
  async ridersAt(q: Tx, stopId: string) {
    return (await q.rows<{ student_id: string }>(`select student_id from riders where $1 in (stop_id, drop_stop_id) and (to_date is null or to_date >= ${TODAY})`, [stopId])).map((r) => r.student_id)
  }

  /** Only what someone in charge of buses needs to pick a student. */
  students(q: Tx, find: string) {
    return q.rows(
      `select c.id, ${NAME('c')} as name, c.admission_no, t.name || ' ' || b.name as section, s.name as stop, o.name as route
       from students c ${SITS} left join batches b on b.id = e.batch_id left join standards t on t.id = b.standard_id
       left join lateral (select x.* from riders x where x.student_id = c.id and (x.to_date is null or x.to_date >= ${TODAY}) order by x.from_date limit 1) r on true left join stops s on s.id = r.stop_id left join routes o on o.id = s.route_id
       where c.exited_on is null and (${NAME('c')} ilike $1 or c.admission_no ilike $1) order by lower(c.first_name), lower(c.last_name), c.id limit 10`,
      [`%${find.replace(/[\\%_]/g, '\\$&')}%`],
    )
  }
  ride(q: Tx, studentId: string) {
    return q.one(`select r.*, s.name || coalesce(' and ' || h.name, '') as stop, o.name as route from riders r join stops s on s.id = r.stop_id left join stops h on h.id = r.drop_stop_id join routes o on o.id = s.route_id where r.student_id = $1 and (r.to_date is null or r.to_date >= ${TODAY}) order by r.from_date desc limit 1`, [studentId])
  }
  /** Everyone who rides now or will later, once each. */
  riders(q: Tx) {
    return q.rows(
      `select r.id, c.id as student_id, ${NAME('c')} as name, c.admission_no, t.name || ' ' || b.name as section, r.mode, r.from_date, r.to_date, r.stop_id, r.drop_stop_id, s.route_id, o.name as route, s.name as stop, h.route_id as drop_route_id, p.name as drop_route, h.name as drop_stop,
         case r.mode when 'both' then greatest(s.monthly_paise, h.monthly_paise) else s.one_way_paise end as fee_paise
       from riders r join students c on c.id = r.student_id join stops s on s.id = r.stop_id join routes o on o.id = s.route_id left join stops h on h.id = r.drop_stop_id left join routes p on p.id = h.route_id
       ${SITS} left join batches b on b.id = e.batch_id left join standards t on t.id = b.standard_id
       where r.to_date is null or r.to_date >= ${TODAY} order by lower(c.first_name), lower(c.last_name), r.from_date`,
    )
  }
  /** Every stop still in use, for choosing one. */
  allStops(q: Tx) {
    return q.rows('select id, route_id, name, monthly_paise, one_way_paise from stops where not is_removed order by position')
  }
  addRide(q: Tx, schoolId: string, studentId: string, stopId: string, dropStopId: string | null, mode: string, from: string) {
    return q.rows('insert into riders (school_id, student_id, stop_id, drop_stop_id, mode, from_date) values ($1, $2, $3, $4, $5, $6)', [schoolId, studentId, stopId, dropStopId, mode, from])
  }
  /** Takes back a ride that has not begun, and lets the one before it go on. */
  async dropPlanned(q: Tx, id: string, studentId: string, from: string) {
    await q.rows('delete from riders where id = $1', [id])
    await q.rows('update riders set to_date = null where student_id = $1 and to_date = $2::date - 1', [studentId, from])
  }
  keepOn(q: Tx, id: string) {
    return q.rows('update riders set to_date = null where id = $1', [id])
  }
  /** Whether a bus of this route is on the road now, in any of these ways. */
  running(q: Tx, routeId: string, ways: readonly string[]) {
    return q.one(`select id from trips where route_id = $1 and date = ${TODAY} and direction = any($2) and ended_at is null for update`, [routeId, ways])
  }
  /** Ends the ride the day before. A ride that had not begun by then never happened. */
  async endRide(q: Tx, studentId: string, from: string) {
    await q.rows('delete from riders where student_id = $1 and from_date >= $2', [studentId, from])
    await q.rows('update riders set to_date = $2::date - 1 where student_id = $1 and (to_date is null or to_date >= $2)', [studentId, from])
  }

  /** Changes from today on. Null means every route. */
  days(q: Tx, routeId: string | null) {
    return q.rows(
      `select d.*, r.name as route, v.name as vehicle, ${NAME('s')} as driver, ${NAME('a')} as attendant from route_days d join routes r on r.id = d.route_id left join vehicles v on v.id = d.vehicle_id left join staff s on s.id = d.driver_id left join staff a on a.id = d.attendant_id
       where ($1::uuid is null or d.route_id = $1) and d.date >= ${TODAY} order by d.date, r.name, d.direction desc`,
      [routeId],
    )
  }
  setDay(q: Tx, schoolId: string, routeId: string, way: string, d: DayInput) {
    return q.rows(
      `insert into route_days (school_id, route_id, date, vehicle_id, driver_id, attendant_id, delay_minutes, is_cancelled, note, direction) values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10) on conflict (route_id, date, direction) do update set vehicle_id = excluded.vehicle_id, driver_id = excluded.driver_id, attendant_id = excluded.attendant_id,
         delay_minutes = excluded.delay_minutes, is_cancelled = excluded.is_cancelled, note = excluded.note`,
      [schoolId, routeId, d.date, d.vehicleId, d.driverId, d.attendantId, d.delayMinutes, d.isCancelled, d.note, way],
    )
  }
  async removeDay(q: Tx, routeId: string, day: string, ways: string[]) {
    return (await q.rows('delete from route_days where route_id = $1 and date = $2 and direction = any($3) returning direction', [routeId, day, ways])).length > 0
  }
  /** Parents and students of these trips on a day, each once. */
  families(q: Tx, routeId: string, day: string, ways: string[]) {
    return q.rows<Reader>(
      `select distinct on (f.user_id) f.user_id, f.student_id from rides r join stops s on s.id = r.stop_id join ${FAMILY} f on f.student_id = r.student_id where s.route_id = $1 and r.direction = any($3) and ${RIDES('r', '$2::date')}`,
      [routeId, day, ways],
    )
  }
}

@Injectable()
export class TransportService {
  constructor(private db: Db, private repo: TransportRepository, private students: StudentsRepository, private fees: FeesService, private settings: SettingsService) {}

  overview(ctx: SchoolCtx) {
    return this.db.tx(ctx, async (q) => ({ routes: await this.repo.routes(q), vehicles: await this.repo.vehicles(q), crew: await this.repo.crew(q), stops: await this.repo.allStops(q), days: await this.repo.days(q, null) }))
  }
  riders(ctx: SchoolCtx) {
    return this.db.tx(ctx, (q) => this.repo.riders(q))
  }
  route(ctx: SchoolCtx, id: string) {
    return this.db.tx(ctx, async (q) => ({ ...(await this.findRoute(q, id)), list: await this.repo.stops(q, id), days: await this.repo.days(q, id), radius: (await this.settings.values(q)).stopRadius }))
  }
  private async findRoute(q: Tx, id: string) {
    const [r] = await this.repo.routes(q, id)
    if (!r) throw notFound('route')
    return r
  }
  private async checkCrew(q: Tx, driverId: string | null, attendantId: string | null) {
    if (driverId && !(await this.repo.isCrew(q, driverId, 'driver'))) throw new AppError(400, 'INVALID_INPUT', 'Choose an active staff member with the driver role.', { driverId: 'Choose a driver.' })
    if (attendantId && !(await this.repo.isCrew(q, attendantId, 'attendant'))) throw new AppError(400, 'INVALID_INPUT', 'Choose an active staff member with the bus attendant role.', { attendantId: 'Choose a bus attendant.' })
  }

  saveVehicle(ctx: SchoolCtx, id: string | null, v: VehicleInput) {
    return this.db.tx(ctx, async (q) => {
      await this.checkCrew(q, v.driverId, v.attendantId)
      const old = id ? await this.repo.vehicle(q, id) : null
      if (id && !old) throw notFound('bus')
      if (id) await this.repo.updateVehicle(q, id, v)
      const saved = id ?? (await this.repo.addVehicle(q, ctx.schoolId, v))
      const now = (await this.repo.vehicles(q)).find((x) => x.id === saved)!
      await audit(q, ctx, id ? 'changed' : 'added', 'bus', saved, old ? { name: old.name, plate: old.plate, seats: old.capacity } : null, { name: v.name, plate: v.plate, seats: v.capacity, driver: now.driver, attendant: now.attendant, insuranceUntil: v.insuranceUntil, fitnessUntil: v.fitnessUntil, pollutionUntil: v.pollutionUntil })
      return { id: saved }
    })
  }
  removeVehicle(ctx: SchoolCtx, id: string) {
    return this.db.tx(ctx, async (q) => {
      const old = await this.repo.vehicle(q, id)
      if (!old) throw notFound('bus')
      const promised = await q.one(`select r.name from route_days d join routes r on r.id = d.route_id where d.vehicle_id = $1 and d.date >= ${TODAY} limit 1`, [id])
      if (promised) throw new AppError(409, 'IN_USE', `${promised.name} uses this bus on a day soon. Change that day first.`)
      await this.inUse('A route uses this bus. Give the route another bus first.', () => q.rows('delete from vehicles where id = $1', [id]))
      await audit(q, ctx, 'removed', 'bus', id, { name: old.name }, null)
    })
  }
  private async inUse(message: string, work: () => Promise<unknown>) {
    try {
      await work()
    } catch (e) {
      if ((e as { code?: string }).code !== '23503') throw e
      throw new AppError(409, 'IN_USE', message)
    }
  }

  saveRoute(ctx: SchoolCtx, id: string | null, r: RouteInput) {
    return this.db.tx(ctx, async (q) => {
      if (r.vehicleId && !(await this.repo.vehicle(q, r.vehicleId))) throw notFound('bus')
      if (id) await this.repo.lockRoute(q, id)
      const old = id ? await this.findRoute(q, id) : null
      if (id) for (const way of WAYS.filter((w) => !waysOf(r.runs).includes(w))) {
        const n = await this.repo.ridersOn(q, id, way)
        if (n) throw new AppError(409, 'IN_USE', `${n} ${n === 1 ? 'student uses' : 'students use'} this route in the ${way}. Change their bus first.`)
        await this.repo.dropDays(q, id, way)
      }
      if (id) await this.repo.updateRoute(q, id, r)
      const saved = id ?? (await this.repo.addRoute(q, ctx.schoolId, r))
      const show = (x: any) => ({ name: x.name, bus: x.vehicle, runs: x.runs, morning: x.morning_at, evening: x.evening_at })
      await audit(q, ctx, id ? 'changed' : 'added', 'route', saved, old && show(old), show(await this.findRoute(q, saved)))
      return { id: saved }
    })
  }
  removeRoute(ctx: SchoolCtx, id: string) {
    return this.db.tx(ctx, async (q) => {
      const r = await this.findRoute(q, id)
      await this.inUse('Students or past trips belong to this route, so it cannot be removed. You can rename it.', () => this.repo.removeRoute(q, id))
      await audit(q, ctx, 'removed', 'route', id, { name: r.name }, null)
    })
  }

  /** A new stop goes last. The times of the whole route are learned again, except any typed for this stop. */
  addStop(ctx: SchoolCtx, routeId: string, s: StopInput) {
    return this.db.tx(ctx, async (q) => {
      await this.repo.lockRoute(q, routeId)
      const r = await this.findRoute(q, routeId)
      await this.repo.clearTimes(q, routeId)
      const id = await this.repo.addStop(q, ctx.schoolId, routeId, s)
      await audit(q, ctx, 'added', 'bus stop', id, null, { route: r.name, name: s.name, bothWays: rupees(s.monthlyPaise), oneWay: rupees(s.oneWayPaise), ...placed(s) })
      return { id }
    })
  }
  updateStop(ctx: SchoolCtx, id: string, s: StopInput) {
    return this.db.tx(ctx, async (q) => {
      await this.fees.turn(q)
      const old = await this.findStop(q, id)
      await this.repo.updateStop(q, id, s)
      // A new fee applies from this month. Months already charged keep theirs.
      if (old.monthly_paise !== s.monthlyPaise || old.one_way_paise !== s.oneWayPaise) await this.fees.syncStudents(q, await this.repo.ridersAt(q, id))
      await audit(q, ctx, 'changed', 'bus stop', id, { route: old.route, name: old.name, bothWays: rupees(old.monthly_paise), oneWay: rupees(old.one_way_paise), morning: old.morning_at, evening: old.evening_at },
        { name: s.name, bothWays: rupees(s.monthlyPaise), oneWay: rupees(s.oneWayPaise), morning: s.morningAt, evening: s.eveningAt, ...placed(s) })
    })
  }
  private async findStop(q: Tx, id: string) {
    const s = await this.repo.stop(q, id)
    if (!s) throw notFound('stop')
    return s
  }
  removeStop(ctx: SchoolCtx, id: string) {
    return this.db.tx(ctx, async (q) => {
      await this.fees.turn(q)
      const s = await this.findStop(q, id)
      await this.repo.lockRoute(q, s.route_id)
      const riders = (await this.repo.ridersAt(q, id)).length
      if (riders) throw new AppError(409, 'IN_USE', `${riders} ${riders === 1 ? 'student uses' : 'students use'} this stop. Move them to another stop first.`)
      await this.repo.removeStop(q, id)
      await this.repo.clearTimes(q, s.route_id)
      await audit(q, ctx, 'removed', 'bus stop', id, { route: s.route, name: s.name }, null)
    })
  }
  reorder(ctx: SchoolCtx, routeId: string, ids: string[]) {
    return this.db.tx(ctx, async (q) => {
      await this.repo.lockRoute(q, routeId)
      const r = await this.findRoute(q, routeId)
      const old = await this.repo.stops(q, routeId)
      if (old.length !== ids.length || new Set(ids).size !== ids.length || old.some((s) => !ids.includes(s.id))) throw new AppError(409, 'LIST_CHANGED', 'The stops of this route have changed. Refresh the page.')
      if (await this.repo.running(q, routeId, WAYS)) throw new AppError(409, 'TRIP_RUNNING', 'This bus is on the road now. Change the order after the trip.')
      await this.repo.setOrder(q, ids)
      await this.repo.clearTimes(q, routeId)
      const name = (id: string) => old.find((s) => s.id === id)!.name
      await audit(q, ctx, 'reordered', 'route', routeId, { name: r.name, stops: old.map((s) => s.name) }, { stops: ids.map(name) })
    })
  }

  findStudents(ctx: SchoolCtx, find: string) {
    return this.db.tx(ctx, (q) => this.repo.students(q, find))
  }
  /** Puts a student on a stop from a day, or takes them off the bus when no stop is given. Fees follow from that month. */
  setRide(ctx: SchoolCtx, studentId: string, b: z.infer<typeof Ride>) {
    return this.db.tx(ctx, async (q) => {
      await this.fees.turn(q)
      await this.students.today(q)
      await q.rows('select id from students where id = $1 for update', [studentId])
      const s = await this.students.find(q, studentId)
      if (!s) throw notFound('student')
      if (s.exited_on) throw new AppError(409, 'HAS_LEFT', `${s.name} has left the school.`)
      if (!s.batch_id) throw new AppError(409, 'NO_SECTION', `Give ${s.name} a section first. Bus fees are charged with the section’s year.`)
      const stop = b.stopId ? await this.findStop(q, b.stopId) : null
      const home = stop && b.mode === 'both' && b.dropStopId && b.dropStopId !== b.stopId ? await this.findStop(q, b.dropStopId) : null
      for (const [way, at, field] of [['morning', b.mode !== 'drop' && stop, 'stopId'], ['evening', b.mode !== 'pickup' && (home ?? stop), home ? 'dropStopId' : 'stopId']] as const)
        if (at && !waysOf(await this.repo.runs(q, at.route_id)).includes(way)) throw new AppError(400, 'INVALID_INPUT', `${at.route} does not run in the ${way}.`, { [field]: `${at.route} does not run in the ${way}.` })
      const old = await this.repo.ride(q, studentId)
      if (!stop && !old) throw new AppError(409, 'NO_BUS', `${s.name} does not use the bus.`)
      // Buses are given by the month, and the month may have begun before the student came.
      if (b.from < s.joined_on && b.from.slice(0, 7) === s.joined_on.slice(0, 7)) b = { ...b, from: s.joined_on }
      if (b.from < s.joined_on) throw new AppError(400, 'INVALID_INPUT', 'They joined after this day.', { from: `Choose ${s.joined_on} or later.` })
      const planned = !!old && !old.to_date && old.from_date > (await this.students.today(q))
      if (planned) await this.repo.dropPlanned(q, old.id, studentId, old.from_date)
      // A planned end can be moved to another day.
      else if (old?.to_date && !stop) await this.repo.keepOn(q, old.id)
      await this.repo.endRide(q, studentId, b.from)
      if (stop) await this.repo.addRide(q, ctx.schoolId, studentId, stop.id, home?.id ?? null, b.mode, b.from)
      await this.fees.syncStudents(q, [studentId], planned && old.from_date < b.from ? old.from_date : b.from)
      await audit(q, ctx, stop ? 'changed' : 'ended', 'bus use', studentId, old ? { name: s.name, route: old.route, stop: old.stop, mode: old.mode } : { name: s.name }, stop ? { route: stop.route, stop: stop.name, ...(home && { homeRoute: home.route, homeStop: home.name }), mode: b.mode, from: b.from } : { from: b.from })
    })
  }

  setDay(ctx: SchoolCtx, routeId: string, d: DayInput) {
    return this.db.tx(ctx, async (q) => {
      const r = await this.findRoute(q, routeId)
      if (d.date < (await this.students.today(q))) throw new AppError(400, 'INVALID_INPUT', 'Choose today or a later day.', { date: 'This day is over.' })
      if (!d.vehicleId && !d.driverId && !d.attendantId && !d.delayMinutes && !d.isCancelled) throw new AppError(400, 'INVALID_INPUT', 'Choose what is different on this day.')
      await this.checkCrew(q, d.driverId, d.attendantId)
      const bus = d.vehicleId ? await this.repo.vehicle(q, d.vehicleId) : null
      if (d.vehicleId && !bus) throw notFound('bus')
      const ways = waysOf(d.trip).filter((x) => waysOf(r.runs).includes(x))
      if (!ways.length) throw new AppError(400, 'INVALID_INPUT', `This route does not run in the ${d.trip}.`, { trip: 'Choose the other trip.' })
      for (const way of ways) await this.repo.setDay(q, ctx.schoolId, routeId, way, d)
      // The driver's page then says why, and nobody follows a bus that does not come.
      if (d.isCancelled && d.date === (await this.students.today(q)) && (await this.repo.running(q, routeId, ways))) {
        await q.rows(`update trips set ended_at = now() where route_id = $1 and date = $2 and direction = any($3) and ended_at is null`, [routeId, d.date, ways])
        await audit(q, ctx, 'ended', 'bus trip', routeId, null, { route: r.name, reason: 'cancelled by the office' })
      }
      const news = d.isCancelled ? 'No bus' : [d.delayMinutes && `About ${d.delayMinutes} minutes late`, bus && `Another bus: ${bus.name}${bus.plate && `, ${bus.plate}`}`, !bus && (d.driverId || d.attendantId) && 'Different staff on the bus'].filter(Boolean).join('. ')
      await notifyFamilies(q, ctx.schoolId, await this.repo.families(q, routeId, d.date, ways), 'bus_change', randomUUID(), `${r.name}, ${nice(d.date)}${only(d.trip)}: ${news}.${d.note && ` ${d.note}`}`, '/my/bus')
      const crew = await q.rows<{ user_id: string }>('select user_id from staff where id in ($1, $2)', [d.driverId, d.attendantId])
      await notify(q, ctx.schoolId, crew.map((x) => x.user_id), 'bus_change', randomUUID(), `You are on ${r.name}, ${nice(d.date)}${only(d.trip)}: ${news}.${d.note && ` ${d.note}`}`, '/bus')
      await audit(q, ctx, 'changed for one day', 'route', routeId, null, { name: r.name, date: d.date, trip: d.trip, change: news, note: d.note })
    })
  }
  removeDay(ctx: SchoolCtx, routeId: string, day: string, t: z.infer<typeof trip>) {
    return this.db.tx(ctx, async (q) => {
      const r = await this.findRoute(q, routeId)
      if (!(await this.repo.removeDay(q, routeId, day, waysOf(t)))) throw notFound('change')
      await notifyFamilies(q, ctx.schoolId, await this.repo.families(q, routeId, day, waysOf(t)), 'bus_change', randomUUID(), `${r.name}, ${nice(day)}${only(t)}: back to normal.`, '/my/bus')
      await audit(q, ctx, 'back to normal', 'route', routeId, null, { name: r.name, date: day, trip: t })
    })
  }
}

@Controller('transport')
export class TransportController {
  constructor(private service: TransportService) {}
  @Get() @Needs('transport', 'view')
  overview(@Who() ctx: SchoolCtx) {
    return this.service.overview(ctx)
  }
  @Get('riders') @Needs('transport', 'view')
  riders(@Who() ctx: SchoolCtx) {
    return this.service.riders(ctx)
  }
  @Get('students') @Needs('transport', 'edit')
  students(@Who() ctx: SchoolCtx, @Query(new Valid(Find)) f: z.infer<typeof Find>) {
    return this.service.findStudents(ctx, f.find)
  }
  @Put('students/:id') @HttpCode(204) @Needs('transport', 'edit')
  async ride(@Who() ctx: SchoolCtx, @Param('id') studentId: string, @Body(new Valid(Ride)) b: z.infer<typeof Ride>) {
    await this.service.setRide(ctx, studentId, b)
  }
  @Post('vehicles') @Needs('transport', 'edit')
  addVehicle(@Who() ctx: SchoolCtx, @Body(new Valid(Vehicle)) v: VehicleInput) {
    return this.service.saveVehicle(ctx, null, v)
  }
  @Put('vehicles/:id') @Needs('transport', 'edit')
  updateVehicle(@Who() ctx: SchoolCtx, @Param('id') vehicleId: string, @Body(new Valid(Vehicle)) v: VehicleInput) {
    return this.service.saveVehicle(ctx, vehicleId, v)
  }
  @Delete('vehicles/:id') @HttpCode(204) @Needs('transport', 'edit')
  async removeVehicle(@Who() ctx: SchoolCtx, @Param('id') vehicleId: string) {
    await this.service.removeVehicle(ctx, vehicleId)
  }
  @Post('routes') @Needs('transport', 'edit')
  addRoute(@Who() ctx: SchoolCtx, @Body(new Valid(Route)) r: RouteInput) {
    return this.service.saveRoute(ctx, null, r)
  }
  @Get('routes/:id') @Needs('transport', 'view')
  route(@Who() ctx: SchoolCtx, @Param('id') routeId: string) {
    return this.service.route(ctx, routeId)
  }
  @Put('routes/:id') @Needs('transport', 'edit')
  updateRoute(@Who() ctx: SchoolCtx, @Param('id') routeId: string, @Body(new Valid(Route)) r: RouteInput) {
    return this.service.saveRoute(ctx, routeId, r)
  }
  @Delete('routes/:id') @HttpCode(204) @Needs('transport', 'edit')
  async removeRoute(@Who() ctx: SchoolCtx, @Param('id') routeId: string) {
    await this.service.removeRoute(ctx, routeId)
  }
  @Post('routes/:id/stops') @Needs('transport', 'edit')
  addStop(@Who() ctx: SchoolCtx, @Param('id') routeId: string, @Body(new Valid(Stop)) s: StopInput) {
    return this.service.addStop(ctx, routeId, s)
  }
  @Put('routes/:id/order') @HttpCode(204) @Needs('transport', 'edit')
  async order(@Who() ctx: SchoolCtx, @Param('id') routeId: string, @Body(new Valid(Order)) b: z.infer<typeof Order>) {
    await this.service.reorder(ctx, routeId, b.ids)
  }
  @Put('routes/:id/day') @HttpCode(204) @Needs('transport', 'edit')
  async day(@Who() ctx: SchoolCtx, @Param('id') routeId: string, @Body(new Valid(Day)) d: DayInput) {
    await this.service.setDay(ctx, routeId, d)
  }
  @Delete('routes/:id/day/:date') @HttpCode(204) @Needs('transport', 'edit')
  async removeDay(@Who() ctx: SchoolCtx, @Param('id') routeId: string, @Param('date', new Valid(date)) day: string, @Query(new Valid(OneTrip)) t: z.infer<typeof OneTrip>) {
    await this.service.removeDay(ctx, routeId, day, t.trip)
  }
  @Put('stops/:id') @HttpCode(204) @Needs('transport', 'edit')
  async updateStop(@Who() ctx: SchoolCtx, @Param('id') stopId: string, @Body(new Valid(Stop)) s: StopInput) {
    await this.service.updateStop(ctx, stopId, s)
  }
  @Delete('stops/:id') @HttpCode(204) @Needs('transport', 'edit')
  async removeStop(@Who() ctx: SchoolCtx, @Param('id') stopId: string) {
    await this.service.removeStop(ctx, stopId)
  }
}
