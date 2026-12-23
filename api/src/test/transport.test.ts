import assert from 'node:assert/strict'
import { after, before, describe, test } from 'node:test'
import type { Client } from '../demo.js'
import { arrivals, arrivedAt, metres } from '../transport/run.js'
import { classroom, ok, person, start, type World } from './setup.js'

let w: World
let admin: Client
let today: string
let y: number
before(async () => {
  w = await start()
  admin = w.a.admin
  y = Number(w.a.year.starts_on.slice(0, 4))
  today = (await w.db.query(`select (now() at time zone 'Asia/Kolkata')::date as d`)).rows[0].d
})
after(() => w.stop())
const code = async (p: ReturnType<Client>) => { const r = await p; return [r.status, r.body?.code] }
const shift = (d: string, n: number) => new Date(Date.parse(d) + n * 86_400_000).toISOString().slice(0, 10)
const fees = async (id: string) => (await ok(admin('GET', `/fees/students/${id}`))).charges.map((c: any) => [c.name, c.due_on, c.amount_paise])
const ride = (id: string, stopId: string | null, from: string, mode = 'both') => admin('PUT', `/transport/students/${id}`, { stopId, from, mode })
const setting = (k: string, value: unknown) => ok(admin('PUT', `/settings/${k}`, { value }))

// Stops about 1.1 km apart on a straight road north. 0.001 degrees of latitude is about 111 m.
const at = (n: number) => ({ lat: 17.4 + n * 0.01, lng: 78.4, accuracy: 12 })

async function bus(name: string, stops: [string, number, number][] = [['Lake', 1000, 600], ['Mill', 1200, 700], ['Park', 1500, 900]]) {
  const [driver, attendant] = [await person(w, admin, ['driver']), await person(w, admin, ['attendant'])]
  const v = await ok(admin('POST', '/transport/vehicles', { name: `Bus ${name}`, plate: 'TS09 1234', capacity: 2, driverId: driver.id, attendantId: attendant.id }))
  const r = await ok(admin('POST', '/transport/routes', { name: `Route ${name}`, vehicleId: v.id }))
  const ids: string[] = []
  for (const [s, both, one] of stops) ids.push((await ok(admin('POST', `/transport/routes/${r.id}/stops`, { name: s, monthlyPaise: both * 100, oneWayPaise: one * 100 }))).id)
  return { driver, attendant, vehicleId: v.id as string, routeId: r.id as string, stops: ids }
}

describe('the sums of a live bus', () => {
  test('distance', () => {
    assert.ok(Math.abs(metres(at(0), at(1)) - 1112) < 2)
    assert.equal(metres(at(0), at(0)), 0)
  })
  test('reaching a stop: only the next two count', () => {
    const s = [0, 1, 2, 3].map((n) => ({ lat: at(n).lat, lng: 78.4, reached: false }))
    const near = (n: number) => ({ lat: at(n).lat + 0.001, lng: 78.4 })
    assert.deepEqual([near(0), near(1), near(2), near(3)].map((p) => arrivedAt(p, s, 150)), [0, 1, -1, -1])
    assert.equal(arrivedAt({ lat: at(0).lat + 0.0014, lng: 78.4 }, s, 150), -1, '155 metres is too far')
    s[0]!.reached = s[1]!.reached = true
    assert.deepEqual([near(1), near(2), near(3)].map((p) => arrivedAt(p, s, 150)), [-1, 2, 3])
    assert.equal(arrivedAt(near(2), [{ lat: null, lng: null, reached: false }], 150), -1)
    assert.deepEqual([100, 200].map((radius) => arrivedAt({ lat: at(0).lat + 0.0014, lng: 78.4 }, [{ lat: at(0).lat, lng: 78.4, radius, reached: false }], 150)), [-1, 0], 'a stop with its own radius')
  })
  test('arrival times: the usual gap from the last stop reached', () => {
    const min = 60_000
    const s = (reached: (number | null)[]) => ['07:10', '07:20', '07:32', null].map((usual, i) => ({ usual, reachedAt: reached[i] ?? null }))
    // Set out at minute 5 instead of 07:00: everything is counted from there.
    assert.deepEqual(arrivals(s([]), { usual: '07:00', at: 5 * min }, 6 * min), [15 * min, 25 * min, 37 * min, null])
    // First stop at minute 20, so the next is 10 minutes on, then 22.
    assert.deepEqual(arrivals(s([20 * min]), { usual: '07:00', at: 5 * min }, 21 * min), [null, 30 * min, 42 * min, null])
    // Later than expected already: any moment now, never in the past.
    assert.deepEqual(arrivals(s([20 * min]), { usual: '07:00', at: 5 * min }, 35 * min), [null, 35 * min, 42 * min, null])
    // 16 minutes past the guess: no guess at all.
    assert.deepEqual(arrivals(s([20 * min]), { usual: '07:00', at: 5 * min }, 46 * min), [null, null, 46 * min, null])
    assert.deepEqual(arrivals(s([]), { usual: null, at: 0 }, 0), [null, null, null, null])
  })
})

describe('bus fees', () => {
  test('a year by hand: both ways, one way, a new stop, and stopping', async () => {
    const b = await bus('F1')
    const c = await classroom(w, w.a, 'B1', ['Asa', 'Bee', 'Cam'])
    const [asa, bee, cam] = c.ids as [string, string, string]
    // June to April is 11 months.
    await ok(ride(asa, b.stops[0]!, w.a.year.starts_on))
    let f = await fees(asa)
    assert.deepEqual([f.length, f[0], f.at(-1), f.reduce((n: number, x: any) => n + x[2], 0)], [11, [`Bus, June ${y}`, `${y}-06-10`, 100000], [`Bus, April ${y + 1}`, `${y + 1}-04-10`, 100000], 1100000])
    // From 20 September, pickup only: 8 months at ₹700. The due day is never before the start.
    await ok(ride(bee, b.stops[1]!, `${y}-09-20`, 'pickup'))
    f = await fees(bee)
    assert.deepEqual([f.length, f[0]], [8, [`Bus, September ${y}`, `${y}-09-20`, 70000]])
    // Moves to a dearer stop from 12 January: January keeps the old fee.
    await ok(ride(asa, b.stops[2]!, `${y + 1}-01-12`))
    assert.deepEqual((await fees(asa)).slice(6).map((x: any) => x[2]), [100000, 100000, 150000, 150000, 150000])
    // Off the bus from 1 March: March and April are dropped.
    await ok(ride(asa, null, `${y + 1}-03-01`))
    assert.deepEqual((await fees(asa)).map((x: any) => x[0]).at(-1), `Bus, February ${y + 1}`)
    // Never started after all.
    await ok(ride(cam, b.stops[0]!, `${y + 1}-02-01`))
    await ok(ride(cam, null, `${y + 1}-02-01`))
    assert.deepEqual(await fees(cam), [])
    assert.deepEqual(await code(ride(cam, null, today)), [409, 'NO_BUS'])
  })
  test('starting part-way through a month follows the setting', async () => {
    const b = await bus('F2')
    const c = await classroom(w, w.a, 'B2', ['Dot'])
    const first = async (from: string) => { await ok(ride(c.ids[0]!, b.stops[0]!, from)); const x = (await fees(c.ids[0]!))[0][2]; await ok(ride(c.ids[0]!, null, from)); return x }
    await setting('busPartMonth', 'half')
    assert.deepEqual([await first(`${y}-09-15`), await first(`${y}-09-16`)], [100000, 50000])
    // 16 to 30 September is 15 of 30 days. 21 to 31 October is 11 of 31: ₹354.84, so ₹355.
    await setting('busPartMonth', 'day')
    assert.deepEqual([await first(`${y}-09-16`), await first(`${y}-10-21`), await first(`${y}-10-01`)], [50000, 35500, 100000])
    await setting('busPartMonth', 'full')
  })
  test('a new fee applies from this month, and paid months never change', async () => {
    const b = await bus('F3')
    const c = await classroom(w, w.a, 'B3', ['Eve'])
    const eve = c.ids[0]!
    await ok(ride(eve, b.stops[0]!, w.a.year.starts_on))
    const all = (await ok(admin('GET', `/fees/students/${eve}`))).charges
    const last = all.at(-1)
    await ok(admin('POST', '/payments', { studentId: eve, amountPaise: 100, mode: 'cash', paidOn: today, requestKey: crypto.randomUUID(), parts: [{ chargeId: last.id, amountPaise: 100 }] }))
    await ok(admin('PUT', `/transport/stops/${b.stops[0]}`, { name: 'Lake', monthlyPaise: 130000, oneWayPaise: 60000 }))
    const now = await fees(eve)
    const expected = all.map((x: any) => (x.id === last.id || x.due_on.slice(0, 7) < today.slice(0, 7) ? 100000 : 130000))
    assert.deepEqual(now.map((x: any) => x[2]), expected)
    // A change in section or the class fees leaves the bus alone.
    await ok(admin('POST', '/fees/items', { batchIds: [c.batchId], name: 'Tuition', applies: 'all', instalments: [{ dueOn: `${y}-07-10`, amountPaise: 500 }] }))
    assert.deepEqual((await fees(eve)).filter((x: any) => x[0] !== 'Tuition'), now)
    const other = await classroom(w, w.a, 'B4', ['Fay'])
    await ok(admin('POST', `/students/${eve}/section`, { batchId: other.batchId, from: today }))
    assert.deepEqual((await fees(eve)).filter((x: any) => x[0] !== 'Tuition'), now)
    assert.deepEqual(await code(admin('DELETE', `/transport/stops/${b.stops[0]}`)), [409, 'IN_USE'])
  })
  test('leaving the school ends the bus, and next year is charged after moving up', async () => {
    const b = await bus('F4')
    const c = await classroom(w, w.a, 'B5', ['Gus', 'Hen'])
    const [gus, hen] = c.ids as [string, string]
    for (const s of [gus, hen]) await ok(ride(s, b.stops[0]!, `${y + 1}-04-01`))
    await ok(admin('POST', `/students/${gus}/exit`, { on: today, tcNo: 'T', reason: 'Moved' }))
    assert.deepEqual(await fees(gus), [])
    const next = await ok(admin('POST', '/years', { startYear: y + 1 }))
    const up = await ok(admin('POST', '/batches', { name: 'Up', standardId: w.a.classes[1].id, yearId: next.id }))
    await ok(admin('POST', `/promotion/${c.batchId}`, { moves: [{ studentId: hen, toBatchId: up.id }], carryDues: true }))
    const f = await fees(hen)
    assert.deepEqual([f.length, f[0][0], f[1][0], f.at(-1)[0]], [12, `Bus, April ${y + 1}`, `Bus, June ${y + 1}`, `Bus, April ${y + 2}`])
    assert.deepEqual((await ok(admin('GET', '/transport/riders'))).filter((x: any) => x.route_id === b.routeId).map((x: any) => x.name), ['Hen'])
  })
})

test('another stop for the way home', async () => {
  const [near, far] = [await bus('H1'), await bus('H2', [['Hill', 1600, 1000]])]
  const c = await classroom(w, w.a, 'H1', ['Oni', 'Pam'])
  const [oni, pam] = c.ids as [string, string]
  const put = (id: string, body: object) => admin('PUT', `/transport/students/${id}`, { from: today, ...body })
  // On at Lake (₹1,000), off at Hill on another route (₹1,600): the dearer fee applies.
  await ok(put(oni, { stopId: near.stops[0], dropStopId: far.stops[0], mode: 'both' }))
  assert.equal((await fees(oni))[0][2], 160000)
  // One way only: the other stop does not count. The same stop twice is one stop.
  await ok(put(pam, { stopId: near.stops[0], dropStopId: far.stops[0], mode: 'pickup' }))
  assert.equal((await fees(pam))[0][2], 60000)
  await ok(put(pam, { stopId: near.stops[0], dropStopId: near.stops[0], mode: 'both' }))
  assert.equal((await fees(pam))[0][2], 100000)
  const names = async (b: typeof near, direction: string) => { const t = await ok(b.driver.as('POST', '/trips', { routeId: b.routeId, direction })); return (await ok(b.driver.as('GET', `/trips/${t.id}`))).stops.flatMap((s: any) => s.riders.map((r: any) => r.name)) }
  assert.deepEqual([await names(near, 'morning'), await names(near, 'evening'), await names(far, 'morning'), await names(far, 'evening')], [['Oni', 'Pam'], ['Pam'], [], ['Oni']])
  const seen = (await ok(c.parent('GET', `/my/${oni}/bus`))).bus.ways
  assert.deepEqual(seen.map((x: any) => [x.direction, x.route, x.stop]), [['morning', 'Route H1', 'Lake'], ['evening', 'Route H2', 'Hill']])
  const count = (await ok(admin('GET', '/transport'))).routes.filter((r: any) => ['Route H1', 'Route H2'].includes(r.name)).map((r: any) => [r.morning, r.evening])
  assert.deepEqual(count, [[2, 1], [0, 1]])
  assert.deepEqual((await ok(admin('GET', '/transport/riders'))).filter((r: any) => r.student_id === oni).map((r: any) => [r.stop, r.drop_stop, r.fee_paise]), [['Lake', 'Hill', 160000]])
  // A stop someone gets off at is in use too, and a new fee there reaches them.
  assert.deepEqual(await code(admin('DELETE', `/transport/stops/${far.stops[0]}`)), [409, 'IN_USE'])
  await ok(admin('PUT', `/transport/stops/${far.stops[0]}`, { name: 'Hill', monthlyPaise: 170000, oneWayPaise: 100000 }))
  assert.equal((await fees(oni))[0][2], 170000)
})

describe('routes and days', () => {
  test('a change for one trip leaves the other alone', async () => {
    const b = await bus('W1')
    const c = await classroom(w, w.a, 'W1', ['Quin'])
    await ok(ride(c.ids[0]!, b.stops[0]!, today, 'pickup'))
    const other = await person(w, admin, ['driver'])
    const ways = async (as: Client) => (await ok(as('GET', '/trips'))).flatMap((r: any) => r.ways.map((x: any) => x.direction))
    await ok(admin('PUT', `/transport/routes/${b.routeId}/day`, { date: today, trip: 'evening', driverId: other.id }))
    assert.deepEqual([await ways(other.as), await ways(b.driver.as)], [['evening'], ['morning']])
    // Quin rides only in the morning, so that parent hears nothing about the evening.
    assert.ok(!(await ok(c.parent('GET', '/notifications'))).some((n: any) => n.type === 'bus_change'))
    assert.deepEqual(await code(b.driver.as('POST', '/trips', { routeId: b.routeId, direction: 'evening' })), [404, 'NOT_FOUND'])
    await ok(b.driver.as('POST', '/trips', { routeId: b.routeId, direction: 'morning' }))
    await ok(admin('PUT', `/transport/routes/${b.routeId}/day`, { date: shift(today, 1), trip: 'both', isCancelled: true }))
    const days = async () => (await ok(admin('GET', '/transport'))).days.filter((d: any) => d.route_id === b.routeId).map((d: any) => [d.date, d.direction])
    assert.deepEqual(await days(), [[today, 'evening'], [shift(today, 1), 'morning'], [shift(today, 1), 'evening']])
    await ok(admin('DELETE', `/transport/routes/${b.routeId}/day/${shift(today, 1)}?trip=morning`))
    assert.deepEqual(await days(), [[today, 'evening'], [shift(today, 1), 'evening']])
  })

  test('a route that runs one way only', async () => {
    const b = await bus('O1')
    const c = await classroom(w, w.a, 'O1', ['Ray'])
    const save = (runs: string) => admin('PUT', `/transport/routes/${b.routeId}`, { name: 'Route O1', vehicleId: b.vehicleId, runs })
    await ok(ride(c.ids[0]!, b.stops[0]!, today))
    assert.deepEqual(await code(save('morning')), [409, 'IN_USE'])
    await ok(ride(c.ids[0]!, b.stops[0]!, today, 'pickup'))
    await ok(admin('PUT', `/transport/routes/${b.routeId}/day`, { date: shift(today, 1), delayMinutes: 5 }))
    await ok(save('morning'))
    assert.deepEqual((await ok(b.driver.as('GET', '/trips')))[0].ways.map((x: any) => x.direction), ['morning'])
    assert.deepEqual(await code(b.driver.as('POST', '/trips', { routeId: b.routeId, direction: 'evening' })), [404, 'NOT_FOUND'])
    const refused = await ride(c.ids[0]!, b.stops[0]!, today)
    assert.deepEqual([refused.status, refused.body.fields], [400, { stopId: 'Route O1 does not run in the evening.' }])
    // Home on another route is fine.
    const home = await bus('O2')
    await ok(admin('PUT', `/transport/students/${c.ids[0]}`, { stopId: b.stops[0], dropStopId: home.stops[0], from: today, mode: 'both' }))
    assert.equal((await ok(c.parent('GET', `/my/${c.ids[0]}/bus`))).bus.ways.length, 2)
    // The evening change went with the evening, and a whole-day change is now for the morning alone.
    const days = async () => (await ok(admin('GET', `/transport/routes/${b.routeId}`))).days.map((d: any) => d.direction)
    assert.deepEqual(await days(), ['morning'])
    await ok(admin('PUT', `/transport/routes/${b.routeId}/day`, { date: shift(today, 1), isCancelled: true }))
    assert.deepEqual(await days(), ['morning'])
    assert.equal((await admin('PUT', `/transport/routes/${b.routeId}/day`, { date: today, trip: 'evening', isCancelled: true })).status, 400)
  })
  test('the place of a stop can be typed, kept and forgotten', async () => {
    const b = await bus('P1', [['Lake', 1000, 600]])
    const save = (more: object) => admin('PUT', `/transport/stops/${b.stops[0]}`, { name: 'Lake', monthlyPaise: 100000, oneWayPaise: 60000, ...more })
    const show = async () => { const r = await ok(admin('GET', `/transport/routes/${b.routeId}`)); return [r.list[0].lat, r.list[0].lng, r.list[0].radius_m, r.places, r.radius] }
    await ok(save({ place: '17.44, 78.35', radiusM: 80 }))
    assert.deepEqual(await show(), [17.44, 78.35, 80, 1, 150])
    await ok(save({}))
    assert.deepEqual(await show(), [17.44, 78.35, null, 1, 150])
    for (const place of ['17.44', '99, 78', 'near the lake']) assert.ok((await save({ place })).body.fields.place)
    await ok(save({ place: '' }))
    assert.deepEqual((await show()).slice(0, 2), [null, null])
  })
  test('changing the stops clears the usual times, not the places', async () => {
    const b = await bus('R1')
    await w.db.query(`update stops set lat = 17, lng = 78, morning_at = '07:10' where route_id = $1`, [b.routeId])
    const show = async () => (await ok(admin('GET', `/transport/routes/${b.routeId}`))).list.map((s: any) => [s.name, s.morning_at, s.lat !== null])
    await ok(admin('PUT', `/transport/routes/${b.routeId}/order`, { ids: [b.stops[2], b.stops[0], b.stops[1]] }))
    assert.deepEqual(await show(), [['Park', null, true], ['Lake', null, true], ['Mill', null, true]])
    assert.deepEqual(await code(admin('PUT', `/transport/routes/${b.routeId}/order`, { ids: [b.stops[2]] })), [409, 'LIST_CHANGED'])
    await ok(admin('DELETE', `/transport/stops/${b.stops[0]}`))
    assert.equal((await show()).length, 2)
    assert.deepEqual(await code(admin('POST', `/transport/routes/${b.routeId}/stops`, { name: 'PARK', monthlyPaise: 0, oneWayPaise: 0 })), [409, 'DUPLICATE'])
    await ok(admin('POST', `/transport/routes/${b.routeId}/stops`, { name: 'Lake', monthlyPaise: 0, oneWayPaise: 0 }))
    assert.deepEqual(await code(admin('DELETE', `/transport/vehicles/${b.vehicleId}`)), [409, 'IN_USE'])
  })
  test('a change for one day moves the bus to another driver, and tells parents', async () => {
    const b = await bus('R2')
    const c = await classroom(w, w.a, 'R2', ['Ivo'])
    await ok(ride(c.ids[0]!, b.stops[0]!, w.a.year.starts_on))
    const other = await person(w, admin, ['driver'])
    assert.deepEqual((await ok(other.as('GET', '/trips'))).length, 0)
    await ok(admin('PUT', `/transport/routes/${b.routeId}/day`, { date: today, driverId: other.id, delayMinutes: 20, note: 'Rain' }))
    assert.deepEqual([(await ok(other.as('GET', '/trips'))).length, (await ok(b.driver.as('GET', '/trips'))).length, (await ok(b.attendant.as('GET', '/trips'))).length], [1, 0, 1])
    assert.match((await ok(c.parent('GET', '/notifications')))[0].body, /Route R2, .*: About 20 minutes late\. Different staff on the bus\. Rain/)
    assert.deepEqual(await code(b.driver.as('POST', '/trips', { routeId: b.routeId, direction: 'morning' })), [404, 'NOT_FOUND'])
    await ok(admin('PUT', `/transport/routes/${b.routeId}/day`, { date: today, isCancelled: true }))
    assert.deepEqual(await code(b.driver.as('POST', '/trips', { routeId: b.routeId, direction: 'morning' })), [409, 'CANCELLED'])
    assert.equal((await ok(c.parent('GET', `/my/${c.ids[0]}/bus`))).bus.ways[0].isCancelled, true)
    await ok(admin('DELETE', `/transport/routes/${b.routeId}/day/${today}`))
    assert.match((await ok(c.parent('GET', '/notifications')))[0].body, /back to normal/)
    assert.equal((await admin('PUT', `/transport/routes/${b.routeId}/day`, { date: shift(today, -1), isCancelled: true })).status, 400)
    // Someone on a bus cannot be switched off, or lose the role.
    const staff = (await ok(admin('GET', '/staff'))).find((s: any) => s.id === b.driver.id)
    const keep = { firstName: staff.first_name, email: staff.email }
    assert.deepEqual(await code(admin('PUT', `/staff/${b.driver.id}`, { ...keep, roles: ['driver'], isActive: false })), [409, 'STILL_ON_BUS'])
    assert.deepEqual(await code(admin('PUT', `/staff/${b.driver.id}`, { ...keep, roles: ['attendant'], isActive: true })), [409, 'STILL_ON_BUS'])
  })
})

test('a whole day on the road', async () => {
  const b = await bus('T1')
  const c = await classroom(w, w.a, 'T1', ['Jan', 'Kit', 'Lou', 'Max'])
  const [jan, kit, lou, max] = c.ids as [string, string, string, string]
  await ok(ride(jan, b.stops[1]!, w.a.year.starts_on))
  await ok(ride(kit, b.stops[1]!, w.a.year.starts_on, 'drop'))
  await ok(ride(lou, b.stops[2]!, w.a.year.starts_on))
  await ok(ride(max, b.stops[0]!, shift(today, 5)))
  await w.db.query(`insert into leave_notices (school_id, student_id, from_date, to_date, reason, sent_by) select $1, $2, $3, $3, 'x', id from users limit 1`, [w.a.id, lou, today])
  const d = b.driver.as
  const parent = () => ok(c.parent('GET', `/my/${jan}/bus`)).then((x) => x.bus)

  // First morning: nothing is known, so the driver taps each stop.
  assert.deepEqual((await parent()).ways.map((t: any) => [t.direction, t.startedAt]), [['morning', null], ['evening', null]])
  const [one, two] = await Promise.all([1, 2].map(() => ok(d('POST', '/trips', { routeId: b.routeId, direction: 'morning' }))))
  assert.equal(one.id, two.id, 'a double tap starts one trip')
  const trip = `/trips/${one.id}`
  let sheet = await ok(d('GET', trip))
  assert.deepEqual(sheet.stops.map((s: any) => [s.name, s.riders.map((r: any) => [r.name, r.on_leave])]), [['Lake', []], ['Mill', [['Jan', false]]], ['Park', [['Lou', true]]]])
  assert.match((await ok(c.parent('GET', '/notifications')))[0].body, /morning bus has started for Jan/)
  assert.deepEqual((await ok(d('POST', `${trip}/position`, at(0)))).reached, [], 'no place is known yet')
  await ok(d('POST', `${trip}/stops/${b.stops[0]}`, at(0)))
  await ok(d('DELETE', `${trip}/stops/${b.stops[0]}`))
  assert.equal((await ok(d('GET', trip))).stops[0].hasPlace, false, 'undoing forgets the place too')
  await ok(d('POST', `${trip}/stops/${b.stops[0]}`, at(0)))
  assert.match((await ok(c.parent('GET', '/notifications')))[0].body, /on its way to Mill/)
  await ok(d('POST', `${trip}/stops/${b.stops[1]}`, { ...at(1), accuracy: 500 }))
  assert.equal((await ok(d('GET', trip))).stops[1].hasPlace, false, 'a vague place is not saved')
  await ok(d('DELETE', `${trip}/stops/${b.stops[1]}`))
  await ok(d('POST', `${trip}/stops/${b.stops[1]}`, at(1)))
  await ok(d('POST', `${trip}/stops/${b.stops[2]}`, {}))
  await ok(d('PUT', `${trip}/missed/${jan}`, { missed: true }))
  assert.match((await ok(c.parent('GET', '/notifications')))[0].body, /Jan did not get on the morning bus/)
  assert.equal((await parent()).ways[0].missed, true)
  await ok(d('PUT', `${trip}/missed/${jan}`, { missed: false }))
  assert.ok(!(await ok(c.parent('GET', '/notifications'))).some((n: any) => n.type === 'bus_missed'))
  assert.equal((await d('PUT', `${trip}/missed/${kit}`, { missed: true })).status, 404, 'Kit rides only in the evening')

  // What a parent may see.
  const seen = await parent()
  assert.ok(!/"lat"|"lng"|Kit|Lou/.test(JSON.stringify(seen)), 'no position and no other children')
  assert.deepEqual([seen.ways[0].route, seen.ways[0].stop, seen.ways[0].plate], ['Route T1', 'Mill', 'TS09 1234'])
  assert.deepEqual(seen.ways[0].stops.map((s: any) => [s.name, s.isMine, !!s.reachedAt]), [['Lake', false, true], ['Mill', true, true], ['Park', false, true]])
  await ok(d('POST', `${trip}/end`))
  assert.deepEqual(await code(d('POST', `${trip}/position`, at(1))), [409, 'TRIP_OVER'])
  assert.deepEqual((await w.db.query(`select action, count(*)::int as n from audit_log where entity_id = any($1) and entity = 'bus stop' and action like '%reached' group by 1 order by 1`, [b.stops])).rows, [{ action: 'reached', n: 5 }, { action: 'undid reached', n: 2 }])

  // The evening runs backwards. Two places are known now, so the phone marks them.
  const e = await ok(b.attendant.as('POST', '/trips', { routeId: b.routeId, direction: 'evening' }))
  const eve = `/trips/${e.id}`
  sheet = await ok(d('GET', eve))
  assert.deepEqual(sheet.stops.map((s: any) => [s.name, s.riders.map((r: any) => r.name)]), [['Park', ['Lou']], ['Mill', ['Jan', 'Kit']], ['Lake', []]])
  assert.deepEqual((await ok(d('POST', `${eve}/position`, { ...at(1), accuracy: 900 }))).reached, [], 'too vague')
  // Park has no saved place, so it is passed when the bus reaches Mill.
  assert.deepEqual((await ok(d('POST', `${eve}/position`, at(1)))).reached, ['Park', 'Mill'])
  assert.deepEqual((await ok(d('POST', `${eve}/position`, at(1)))).reached, [], 'only once')
  assert.deepEqual((await ok(d('POST', `${eve}/position`, at(0)))).reached, ['Lake'])
  assert.deepEqual((await ok(d('GET', eve))).stops.map((s: any) => s.how), ['passed', 'gps', 'gps'])

  // The transport manager watches: names and stops, no phone numbers, and no running it.
  const manager = await person(w, admin, ['transport_manager'])
  const watched = await ok(manager.as('GET', eve))
  assert.deepEqual([watched.canRun, watched.stops[1].riders[0].name, 'phone' in watched.stops[1].riders[0], 'phone' in (await ok(d('GET', eve))).stops[1].riders[0]], [false, 'Jan', false, true])
  assert.deepEqual(await code(manager.as('POST', `${eve}/end`)), [403, 'NOT_ALLOWED'])

  // Nobody else gets near it.
  const stranger = await person(w, admin, ['driver'])
  for (const [m, path, body] of [['GET', eve], ['POST', `${eve}/position`, at(0)], ['POST', `${eve}/end`], ['PUT', `${eve}/missed/${jan}`, { missed: true }]] as const) {
    assert.equal((await stranger.as(m, path, body)).status, 404, path)
    assert.equal((await w.b.admin(m, path, body)).status, 404, path)
  }
  const other = await classroom(w, w.a, 'T2', ['Ned'])
  assert.equal((await other.parent('GET', `/my/${jan}/bus`)).status, 404)
  assert.equal((await ok(other.parent('GET', `/my/${other.ids[0]}/bus`))).bus, null)
  await setting('callDriver', 'no')
  assert.equal((await parent()).ways[0].driverPhone, null)
  // Ended by mistake: starting again opens the same trip.
  await ok(d('POST', `${eve}/end`))
  assert.equal((await ok(d('POST', '/trips', { routeId: b.routeId, direction: 'evening' }))).id, e.id)
  assert.equal((await ok(d('GET', eve))).endedAt, null)
  const view = (await ok(admin('GET', '/trips'))).find((r: any) => r.id === b.routeId)
  assert.deepEqual(view.ways.map((x: any) => x.trip.reached).sort(), [3, 3])
  // Two stops marked at once: the last one is where the bus is, not the one it passed.
  await ok(d('DELETE', `${eve}/stops/${b.stops[0]}`))
  for (const s of [b.stops[1], b.stops[2]]) await ok(d('DELETE', `${eve}/stops/${s}`))
  assert.deepEqual((await ok(d('POST', `${eve}/position`, at(1)))).reached, [], 'undone while the bus still stands there')
  await w.db.query(`update audit_log set created_at = created_at - interval '4 minutes' where entity = 'bus stop' and action = 'undid reached'`)
  assert.deepEqual((await ok(d('POST', `${eve}/position`, at(1)))).reached, ['Park', 'Mill'])
  assert.equal((await ok(d('GET', '/trips')))[0].ways.find((x: any) => x.direction === 'evening').trip.last, 'Mill')
})

test('a spare bus keeps the usual crew, a stop tapped late marks the one before as passed, and ending twice is fine', async () => {
  const b = await bus('Spare')
  const c = await classroom(w, w.a, 'SP', ['Ravi'])
  await ok(ride(c.ids[0]!, b.stops[2]!, today))
  const spare = await ok(admin('POST', '/transport/vehicles', { name: 'Spare bus', plate: '', capacity: 20, driverId: null, attendantId: null }))
  await ok(admin('PUT', `/transport/routes/${b.routeId}/day`, { date: today, trip: 'both', vehicleId: spare.id, driverId: null, attendantId: null, delayMinutes: 0, isCancelled: false, note: '' }))
  const told = async (type: string) => (await ok(c.parent('GET', '/notifications'))).filter((n: any) => n.type === type)
  assert.equal((await told('bus_change'))[0].link, `/my/bus?child=${c.ids[0]}`)
  const { id } = await ok(b.driver.as('POST', `/trips`, { routeId: b.routeId, direction: 'morning' }))
  const trip = `/trips/${id}`
  await ok(b.driver.as('POST', `${trip}/stops/${b.stops[1]}`, {}))
  assert.deepEqual((await ok(b.driver.as('GET', trip))).stops.map((s: any) => s.how), ['passed', 'hand', null])
  assert.equal((await told('bus_near')).length, 1)
  await ok(b.driver.as('DELETE', `${trip}/stops/${b.stops[1]}`))
  assert.equal((await told('bus_near')).length, 0)
  await ok(b.driver.as('POST', `${trip}/end`))
  await ok(b.driver.as('POST', `${trip}/end`))
})
