// How many people can use the app at once? Makes many pretend people who log in, open pages, wait as people do, and save things.
// It writes, so it runs only on a copy of the database called school_load. Use scripts/load.sh, which makes that copy and takes it away again.
import { readdirSync, readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import http from 'node:http'
import { gunzipSync } from 'node:zlib'
const pg = createRequire(new URL('../api/package.json', import.meta.url))('pg')

const { BASE = 'http://127.0.0.1:3101', OWNER_DATABASE_URL, SAMPLE_PASSWORD, LIVE } = process.env
const STEPS = process.env.STEPS || '25,50,100,200,400,600,800,1000,1300,1600,2000', LOGINS = process.env.LOGINS || '2,5,10,20,40,80'
const SECONDS = Number(process.env.SECONDS || 60), SOAK = Number(process.env.SOAK || 300)
const LIMIT = { cpu: Number(process.env.MAX_CPU ?? 85), temp: 88, freeGb: 1.5, liveMs: 1500 }
if (!new URL(OWNER_DATABASE_URL).pathname.endsWith('/school_load')) throw new Error('This test writes. Run it only on the copy called school_load.')

const wait = (ms) => new Promise((r) => setTimeout(r, ms))
const pick = (list) => list[Math.floor(Math.random() * list.length)]
const at = (list, p) => (list.length ? list.toSorted((a, b) => a - b)[Math.min(list.length - 1, Math.floor(list.length * p))] : 0)
const today = new Date(Date.now() + 5.5 * 3_600_000).toISOString().slice(0, 10), month = today.slice(0, 7)

// ---- What is measured, and the safety limits
const agent = new http.Agent({ keepAlive: true, maxSockets: Infinity })
let seen = { page: [], call: new Map(), codes: new Map(), bad: 0, all: 0, bytes: 0, why: new Map() }
const fresh = () => { const s = seen; seen = { page: [], call: new Map(), codes: new Map(), bad: 0, all: 0, bytes: 0, why: new Map() }; return s }
let stop = ''
const host = { cpu: 0, top: 0, temp: 0, free: 99, live: 0, lag: 0 }
let last
const cpu = () => { const [, ...n] = readFileSync('/proc/stat', 'utf8').split('\n')[0].trim().split(/\s+/).map(Number); return { idle: n[3] + n[4], all: n.slice(0, 8).reduce((a, b) => a + b, 0) } }
const temps = () => { try { return Math.max(0, ...readdirSync('/sys/class/hwmon').flatMap((d) => readdirSync(`/sys/class/hwmon/${d}`).filter((f) => /^temp\d+_input$/.test(f)).map((f) => { try { return Number(readFileSync(`/sys/class/hwmon/${d}/${f}`, 'utf8')) / 1000 } catch { return 0 } })).filter((t) => t < 120)) } catch { return 0 } }
let hot = 0, slow = 0
const watch = setInterval(async () => {
  const now = cpu()
  if (last) host.cpu = Math.round(100 - (100 * (now.idle - last.idle)) / Math.max(1, now.all - last.all))
  last = now
  host.top = Math.max(host.top, host.cpu)
  host.temp = Math.max(host.temp, temps())
  host.free = Number(/MemAvailable:\s+(\d+)/.exec(readFileSync('/proc/meminfo', 'utf8'))[1]) / 1_048_576
  const t = performance.now()
  if (LIVE) { const ok = await fetch(`${LIVE}/api/health`, { signal: AbortSignal.timeout(5000) }).then((r) => r.ok, () => false); const ms = ok ? performance.now() - t : 5000; host.live = Math.max(host.live, ms); slow = ms > LIMIT.liveMs ? slow + 1 : 0 }
  hot = host.cpu > LIMIT.cpu ? hot + 1 : 0
  if (hot >= 4) stop ||= `the processor stayed above ${LIMIT.cpu}%`
  if (host.temp > LIMIT.temp) stop ||= `the server is ${host.temp}°C hot`
  if (host.free < LIMIT.freeGb) stop ||= `only ${host.free.toFixed(1)} GB of memory is free`
  if (slow >= 3) stop ||= 'the live site became slow'
}, 2000)
let tick = performance.now()
const lag = setInterval(() => { const n = performance.now(); host.lag = Math.max(host.lag, n - tick - 100); tick = n }, 100)

function call(person, method, path, body, name = path) {
  const data = body === undefined ? undefined : JSON.stringify(body)
  const start = performance.now()
  return new Promise((done) => {
    const end = (status, data = Buffer.alloc(0), headers = {}) => {
      const text = () => (headers['content-encoding'] === 'gzip' ? gunzipSync(data) : data).toString()
      const ms = performance.now() - start
      const key = `${method} ${name.replace(/[0-9a-f]{8}-[0-9a-f-]{27}/g, ':id').replace(/\?.*/, '')}`
      if (!seen.call.has(key)) seen.call.set(key, [])
      seen.call.get(key).push(ms)
      seen.all++
      seen.codes.set(status, (seen.codes.get(status) ?? 0) + 1)
      // 409 is a proper answer, such as "someone else changed this".
      if (status === 0 || (status >= 400 && status !== 409)) { seen.bad++; const w = `${status} ${key} ${text().slice(0, 80)}`; seen.why.set(w, (seen.why.get(w) ?? 0) + 1) }
      done({ status, ms, headers, get body() { try { return JSON.parse(text()) } catch { return null } } })
    }
    const req = http.request(BASE + path, { method, agent, timeout: 30_000, headers: { 'accept-encoding': 'gzip', ...(person?.cookie && { cookie: person.cookie }), ...(data && { 'content-type': 'application/json', 'content-length': Buffer.byteLength(data) }) } }, (res) => {
      const parts = []
      res.on('data', (d) => { parts.push(d); seen.bytes += d.length })
      res.on('end', () => end(res.statusCode, Buffer.concat(parts), res.headers))
      res.on('error', () => end(0, Buffer.from('cut off')))
    })
    req.on('timeout', () => req.destroy(new Error('timeout')))
    req.on('error', (e) => end(0, Buffer.from(e.message)))
    req.end(data)
  })
}
/** Opens a page: all its calls together, as a browser does. */
async function page(p, ...paths) {
  const start = performance.now()
  const all = await Promise.all(paths.filter(Boolean).map((x) => call(p, 'GET', `/api${x}`)))
  seen.page.push(performance.now() - start)
  return all.map((r) => r.body)
}

// ---- The people
const db = new pg.Client({ connectionString: OWNER_DATABASE_URL })
await db.connect()
const rows = async (sql) => (await db.query(sql)).rows
const people = {
  parent: await rows(`select u.phone as login, g.school_id as school, json_agg(l.student_id) as kids from guardians g join users u on u.id = g.user_id join guardian_students l on l.guardian_id = g.id join students c on c.id = l.student_id and c.exited_on is null
    where not exists (select 1 from guardians x where x.user_id = g.user_id and x.id <> g.id) and not exists (select 1 from staff s where s.user_id = g.user_id) group by 1, 2`),
  student: await rows(`select u.username as login, c.school_id as school, json_build_array(c.id) as kids from students c join users u on u.id = c.user_id where c.login_on and c.exited_on is null`),
  teacher: await rows(`select u.email as login, s.school_id as school, b.id as batch from staff s join users u on u.id = s.user_id join batches b on b.class_teacher_id = s.id where s.is_active and not exists (select 1 from guardians g where g.user_id = u.id)`),
  accountant: await rows(`select u.email as login, s.school_id as school from staff s join users u on u.id = s.user_id join staff_roles r on r.staff_id = s.id and r.role = 'accountant' where s.is_active`),
  head: await rows(`select u.email as login, s.school_id as school from staff s join users u on u.id = s.user_id join staff_roles r on r.staff_id = s.id and r.role = 'admin' where s.is_active and u.email like 'head@%'`),
  driver: await rows(`select u.email as login, s.school_id as school, r.id as route from staff s join users u on u.id = s.user_id join vehicles v on v.driver_id = s.id join routes r on r.vehicle_id = v.id`),
}
const debts = await rows('select school_id as school, student_id as student, id, due_paise::int as due from fee_balances where due_paise > 0 order by random() limit 20000')
await db.end()
const enough = Object.entries(people).map(([k, v]) => `${v.length} ${k}s`).join(', ')
/** Of a hundred people online, about this many are of each kind. */
const MIX = [['parent', 70], ['student', 9], ['teacher', 15], ['accountant', 3], ['head', 2], ['driver', 1]]
const kind = () => { let n = Math.random() * 100; return MIX.find(([, share]) => (n -= share) < 0)?.[0] ?? 'parent' }

const files = await (async () => { const html = await call(null, 'GET', '/').then(() => fetch(BASE + '/').then((r) => r.text())); return ['/', ...[...html.matchAll(/(?:src|href)="(\/assets\/[^"]+)"/g)].map((m) => m[1])] })()
async function enter(p) {
  // The first visit also fetches the app itself.
  await Promise.all(files.map((f) => call(null, 'GET', f, undefined, f.replace(/-[\w-]+\./, '.'))))
  const r = await call(p, 'POST', '/api/auth/login', { identifier: p.login, password: SAMPLE_PASSWORD })
  if (r.status !== 204) return false
  p.cookie = r.headers['set-cookie'][0].split(';')[0]
  p.uses = (await page(p, '/auth/me'))[0]?.school?.modules ?? []
  return true
}
const uses = (p, f) => p.uses.includes(f)
/** One thing somebody does. */
const DOES = {
  async parent(p) {
    const c = pick(p.kids), n = Math.random()
    if (n < 0.25) return page(p, '/notifications')
    if (n < 0.45) return page(p, `/my/${c}/attendance?month=${month}`)
    if (n < 0.6) return page(p, `/my/${c}/fees`)
    if (n < 0.72 && uses(p, 'diary')) { await page(p, `/my/${c}/diary`); return Math.random() < 0.15 && call(p, 'POST', `/api/my/${c}/diary`, { body: 'Thank you for the message.' }) }
    if (n < 0.8 && uses(p, 'exams')) return page(p, `/my/${c}/reports`)
    if (n < 0.86 && uses(p, 'timetable')) return page(p, `/my/${c}/timetable`)
    if (uses(p, 'transport')) for (let i = 0; i < 3 && !stop && p.on; i++) { await page(p, `/my/${c}/bus`); await wait(10_000) } // This page asks again every 10 seconds.
    else return page(p, '/my/holidays')
  },
  async student(p) {
    const c = p.kids[0]
    return page(p, pick([`/my/${c}/tests`, `/my/${c}/timetable`, `/my/${c}/attendance?month=${month}`, `/my/${c}/reports`, '/notifications']))
  },
  async teacher(p) {
    const n = Math.random()
    if (n < 0.2) return page(p, '/batches', '/attendance/summary', '/holidays')
    if (n < 0.55) {
      const [, list] = await page(p, '/attendance/sections', `/attendance/${p.batch}/roll-call?date=${today}&number=1`, `/attendance/${p.batch}?month=${month}`)
      const all = list?.students?.map((s) => s.id) ?? []
      await wait(2000)
      return all.length && call(p, 'PUT', `/api/attendance/${p.batch}/roll-call`, { date: today, number: 1, absent: all.filter(() => Math.random() < 0.06) })
    }
    if (n < 0.75 && uses(p, 'diary')) { await page(p, `/diary/thread?batch=${p.batch}`); return Math.random() < 0.3 && call(p, 'POST', '/api/diary', { batchId: p.batch, body: 'Please revise lesson 4 for Monday.' }) }
    if (uses(p, 'exams')) { const [e] = await page(p, '/exams'); const x = pick(e?.exams ?? e ?? []); return x && page(p, `/exams/${x.id}`) }
    return page(p, `/students?batch=${p.batch}`)
  },
  async accountant(p) {
    const n = Math.random()
    if (n < 0.25) return page(p, `/accounts?month=${month}`)
    if (n < 0.45) return page(p, '/fees/sections', '/fees/dues?')
    if (n < 0.6) return page(p, `/accounts/payments?find=${pick(['Reddy', 'Khan', 'Rao', 'Kumar'])}&page=1`)
    const d = debts.find((x) => x.school === p.school && !x.used)
    if (!d) return page(p, '/fees/sections')
    d.used = true
    await page(p, `/fees/students/${d.student}`)
    await wait(3000)
    return call(p, 'POST', '/api/payments', { studentId: d.student, amountPaise: 100, mode: 'cash', paidOn: today, requestKey: crypto.randomUUID(), parts: [{ chargeId: d.id, amountPaise: 100 }] })
  },
  async head(p) {
    const n = Math.random()
    if (n < 0.3) return page(p, '/structure', '/staff', uses(p, 'timetable') && '/timetable', '/batches', '/attendance/summary', '/fees/sections', '/students?state=review', '/holidays', '/years')
    if (n < 0.6) { const [s] = await page(p, `/students?find=${pick(['a', 'sai', 'reddy', 'kav', 'khan'])}&page=1`, '/students?state=review'); await wait(1500); const x = pick(s?.rows ?? []); return x && page(p, `/students/${x.id}`, '/students/form') }
    return page(p, pick(['/audit', '/fees/dues?', '/staff', `/accounts?month=${month}`]))
  },
  async driver(p) {
    if (!p.trip) { const r = await call(p, 'POST', '/api/trips', { routeId: p.route, direction: 'morning' }); p.trip = r.body?.id; if (!p.trip) return page(p, '/trips') }
    for (let i = 0; i < 3 && !stop && p.on; i++) { await call(p, 'POST', `/api/trips/${p.trip}/position`, { lat: 17.4 + Math.random() / 10, lng: 78.3 + Math.random() / 10, accuracy: 12 }); await page(p, `/trips/${p.trip}`); await wait(10_000) }
  },
}
const crowd = []
async function live(k) {
  const p = { ...pick(people[k].length ? people[k] : people.parent), on: true }
  if (!people[k].length) k = 'parent'
  crowd.push(p)
  if (!(await enter(p))) return void crowd.splice(crowd.indexOf(p), 1)
  while (p.on && !stop) {
    await wait(3000 + Math.random() * 10_000) // People read before they tap again.
    if (p.on && !stop) await DOES[k](p)
  }
}
const grow = (to, over) => { const more = to - crowd.length; for (let i = 0; i < more; i++) setTimeout(() => { if (!stop) void live(kind()) }, (i / Math.max(1, more)) * over) }

// ---- The test
const round = (n) => Math.round(n)
function line(what, s, secs) {
  const r = { what, perSecond: round(s.all / secs), half: round(at(s.page, 0.5)), most: round(at(s.page, 0.95)), worst: round(at(s.page, 0.99)), bad: s.bad, badPct: +((100 * s.bad) / Math.max(1, s.all)).toFixed(2), mbit: +((s.bytes * 8) / secs / 1e6).toFixed(1), cpu: host.top, temp: round(host.temp), freeGb: +host.free.toFixed(1), liveMs: round(host.live), testerLag: round(host.lag) }
  console.log(`${String(what).padStart(14)} | ${String(r.perSecond).padStart(5)} req/s | page: half ${r.half} ms, 95% ${r.most} ms, 99% ${r.worst} ms | failed ${r.bad} (${r.badPct}%) | ${r.mbit} Mbit/s | server cpu ${r.cpu}% ${r.temp}°C, ${r.freeGb} GB free | live site ${r.liveMs} ms${r.testerLag > 200 ? ` | TESTER SLOW ${r.testerLag} ms` : ''}`)
  for (const [w, n] of [...s.why].slice(0, 12)) console.log(`                 ${n} x ${w}`)
  if (process.env.CODES) console.log('                 answers:', JSON.stringify([...s.codes]))
  host.top = host.live = host.lag = host.temp = 0
  return r
}
const slowest = (s, n = 8) => [...s.call].filter(([, l]) => l.length > 5).map(([k, l]) => [k, l.length, round(at(l, 0.5)), round(at(l, 0.95))]).sort((a, b) => b[3] - a[3]).slice(0, n)
console.log(`People to pretend to be: ${enough}. Steps of ${SECONDS} s.\n`)
await wait(4000); fresh(); host.top = 0

console.log('PART 1: people online at the same time')
let good = 0, detail
for (const n of STEPS.split(',').map(Number)) {
  const arrive = Math.max(SECONDS * 400, (n - crowd.length) * 33) // At most 30 logins a second: part 3 tests more.
  grow(n, arrive)
  await wait(arrive + 5000); fresh(); host.top = 0 // Counted only when everyone is in.
  await wait(SECONDS * 550)
  const s = fresh(), r = line(`${crowd.length} people`, s, SECONDS * 0.55)
  if (stop) break
  if (r.most > 3000 || r.badPct > 1) { console.log(`                 Stopped here: ${r.badPct > 1 ? 'too many failures' : 'pages take more than 3 seconds'}.`); detail = s; break }
  if (r.most <= 1000) good = n
  detail = s
}
console.log(`\nSlowest calls in the last step (name, how many, half ms, 95% ms):`)
for (const x of slowest(detail)) console.log(`  ${x.join('  ')}`)
if (stop) console.log(`\nSAFETY STOP: ${stop}`)
for (const p of crowd.splice(good)) p.on = false
console.log(`\nComfortable: ${good} people at once (95 of 100 pages within 1 second).`)

if (!stop && SOAK && good) {
  console.log(`\nPART 2: ${good} people for ${SOAK / 60} minutes, to see whether it gets slower or fills the memory`)
  await wait(20_000); fresh()
  for (let i = 0; i < SOAK / 60 && !stop; i++) { grow(good, 5000); await wait(60_000); line(`minute ${i + 1}`, fresh(), 60) }
}
for (const p of crowd) p.on = false
await wait(15_000); fresh(); hot = 0; stop = stop.startsWith('the processor') ? '' : stop

console.log('\nPART 3: everybody logging in at once, such as at 9 in the morning')
for (const n of LOGINS.split(',').map(Number)) {
  if (stop) break
  const jobs = []
  for (let i = 0; i < n * 15 && !stop; i++) { jobs.push(call(null, 'POST', '/api/auth/login', { identifier: pick(people.parent).login, password: SAMPLE_PASSWORD })); await wait(1000 / n) }
  await Promise.all(jobs)
  const s = fresh(), l = s.call.get('POST /api/auth/login') ?? []
  console.log(`${String(n).padStart(4)} logins a second: half ${round(at(l, 0.5))} ms, 95% ${round(at(l, 0.95))} ms, failed ${s.bad}, server cpu ${host.top}%`)
  for (const [w, c] of s.why) console.log(`                 ${c} x ${w}`)
  host.top = 0
  if (at(l, 0.95) > 5000 || s.bad > n) break
}
if (stop) console.log(`\nSAFETY STOP: ${stop}`)
clearInterval(watch); clearInterval(lag); agent.destroy()
console.log('\nDone.')
process.exit(0)
