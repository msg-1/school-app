import { randomUUID } from 'node:crypto'
import pg from 'pg'
import { createApp } from './app.js'
import { hashPassword, newPassword, temporaryPassword } from './common/passwords.js'
import { type Client, client, firstLogin, login } from './demo.js'
import { child, type Family, family, type Rng, rng, worker } from './sample/people.js'
import { type Fee, HOLIDAYS, type Place, type Plan, PLANS } from './sample/plans.js'
import { BANKS } from './sample/questions.js'

/**
 * Adds six made-up schools with about two thousand students, for trying the app out: npm run sample
 * It goes through the same API as the screens, so every rule and total is the real one. It can sit beside other schools, and changes nothing of theirs.
 * Every login gets one password: SAMPLE_PASSWORD, or a new one that is shown at the end. It is never written in the code, because the code is public.
 * To take a school out again, the platform owner deletes it in the app.
 */

type Any = any // eslint-disable-line
type Student = { id: string; f: Family; no: string; level: number; from: string; to: string; ability: number; away: number; batch: Batch; joined: string; isNew: boolean; login?: string; moved?: { was: Batch; on: string } }
type Batch = { id: string; place: Place; name: string; subjects: { id: string; name: string; is_elective: boolean }[]; students: Student[]; teacher?: string; teachers: Map<string, string> }
type Person = { id: string; name: string; group: string; load: number; email: string; phone: string }

const must = async (p: Promise<{ status: number; body: Any }>) => {
  const r = await p
  if (r.status >= 300) throw new Error(`${r.status} ${JSON.stringify(r.body)}`)
  return r.body
}
/** A few at a time, in order of starting. */
async function each<T>(list: T[], work: (x: T, i: number) => Promise<unknown>, atOnce = 6) {
  let next = 0
  await Promise.all(Array.from({ length: atOnce }, async () => { while (next < list.length) { const i = next++; await work(list[i]!, i) } }))
}
const add = (d: string, n: number) => new Date(Date.parse(d) + n * 86_400_000).toISOString().slice(0, 10)
const weekday = (d: string) => new Date(d).getUTCDay()
const bell = (r: Rng) => (r.next() + r.next() + r.next() + r.next() - 2) / 2
const within = (n: number, low: number, high: number) => Math.min(high, Math.max(low, n))
const FIRST_DAY = '2026-06-12'

/** Who teaches a subject. The order matters: "Physical Education" is not Physics. */
const TEACHES: [RegExp, string, string[]][] = [
  [/physical education|well-being|outdoor|karate/i, 'Games', ['B.P.Ed.', 'M.P.Ed.']], [/telugu/i, 'Telugu', ['M.A. Telugu, B.Ed.', 'Telugu Pandit Training']], [/hindi/i, 'Hindi', ['M.A. Hindi, B.Ed.', 'Hindi Pandit Training']], [/sanskrit/i, 'Sanskrit', ['M.A. Sanskrit, B.Ed.']],
  [/english|literature/i, 'English', ['M.A. English, B.Ed.', 'B.A., B.Ed.']], [/math/i, 'Mathematics', ['M.Sc. Mathematics, B.Ed.', 'B.Sc., B.Ed.']], [/physics|physical science/i, 'Physics', ['M.Sc. Physics, B.Ed.', 'B.Sc., B.Ed.']], [/chemistry/i, 'Chemistry', ['M.Sc. Chemistry, B.Ed.']],
  [/biolog|botany|zoology/i, 'Biology', ['M.Sc. Botany, B.Ed.', 'M.Sc. Zoology, B.Ed.']], [/computer|information|informatics|vocational/i, 'Computers', ['M.C.A.', 'B.Tech.']], [/social|histor|geograph|civics|politic|psycholog|sociolog/i, 'Social Studies', ['M.A. History, B.Ed.', 'M.A. Geography, B.Ed.']],
  [/account|business|commerc|econom/i, 'Commerce', ['M.Com., B.Ed.', 'M.A. Economics, B.Ed.']], [/science|environment|world around/i, 'Science', ['M.Sc., B.Ed.', 'B.Sc., B.Ed.']], [/art|music|drawing/i, 'Arts', ['B.F.A.', 'Diploma in Fine Arts']],
]
const groupOf = (subject: string) => TEACHES.find(([re]) => re.test(subject))?.[1] ?? 'English'
const NEED: Record<string, number> = { Mathematics: 7, English: 6, Science: 6, Physics: 6, Chemistry: 6, Biology: 5, 'Social Studies': 5, Commerce: 6, Telugu: 5, Hindi: 4, Sanskrit: 3, Computers: 2, Arts: 2, Games: 2 }

/** Which electives a student takes, by name, as the boards allow them. */
function electives(r: Rng, p: Place, names: string[]): string[] {
  const has = (list: string[]) => list.filter((n) => names.includes(n))
  const second = has(['Telugu', 'Hindi', 'Sanskrit'])
  const one = r.chance(0.6) ? 'Telugu' : r.chance(0.7) ? 'Hindi' : 'Sanskrit'
  const language = second.includes(one) ? one : second[0]!
  const science = r.chance(0.6)
  if (/^(science|isc-science)$/.test(p.course)) return has([...(science ? ['Mathematics'] : ['Biology']), ...(r.chance(0.5) ? ['Computer Science'] : ['Physical Education'])])
  if (/^(commerce|isc-commerce)$/.test(p.course)) return has([...(science ? ['Mathematics'] : []), ...(names.includes('Informatics Practices') && r.chance(0.6) ? ['Informatics Practices'] : r.chance(0.5) ? ['Computer Science', 'Physical Education'].slice(0, 1) : ['Physical Education'])])
  if (p.course.startsWith('state-') && p.level >= 11) return [language]
  if (p.course.startsWith('state-')) return has(['Telugu', 'Hindi'])
  if (p.course === 'secondary' && p.level === 9) return [language, `Third language: ${r.pick(second.filter((l) => l !== language))}`]
  if (p.course === 'secondary') return [language, ...(r.chance(0.6) ? has(['Information Technology']) : [])]
  if (p.course === 'icse-secondary') return [language === 'Sanskrit' ? 'Hindi' : language, ...(r.chance(0.8) ? has(['Physics', 'Chemistry', 'Biology']) : has(['Economics', 'Commercial Studies'])), r.chance(0.7) ? 'Computer Applications' : 'Physical Education']
  return second.length > 2 ? r.shuffle(second).slice(0, 2) : second
}

const LEVEL: Record<string, number> = { Playgroup: -3, Nursery: -2, LKG: -1, UKG: 0 }
const levelOf = (name: string) => Number(/Class (\d+)/.exec(name)?.[1] ?? LEVEL[name.split(' ')[0]!] ?? 0)

class School {
  admin!: Client
  id = ''
  year!: { id: string; starts_on: string; ends_on: string }
  batches: Batch[] = []
  staff: Person[] = []
  students: Student[] = []
  holidays: [string, string][] = []
  head!: { email: string; phone: string }
  constructor(private plan: Plan, private r: Rng, private today: string, private nextPhone: (staff?: boolean) => string, private password: string) {}
  private post = (path: string, body?: unknown) => must(this.admin('POST', path, body))
  private put = (path: string, body: unknown) => must(this.admin('PUT', path, body))
  private get = (path: string) => must(this.admin('GET', path))
  private mail = (p: { firstName: string; lastName: string }) => {
    const base = `${p.firstName}.${p.lastName}`.toLowerCase()
    const taken = this.staff.filter((s) => s.email.startsWith(base)).length + (this.head?.email.startsWith(base) ? 1 : 0)
    return `${base}${taken ? taken + 1 : ''}@${this.plan.domain}`
  }
  private isOff = (d: string) => ((this.plan.settings.weeklyOff as string[] | undefined) ?? ['0']).includes(String(weekday(d))) || this.holidays.some(([a, b]) => d >= a && d <= b)
  private days = (from: string, to: string) => { const list: string[] = []; for (let d = from; d <= to; d = add(d, 1)) if (!this.isOff(d)) list.push(d); return list }

  async open(owner: Client, base: string) {
    const { plan, r } = this
    const person = worker(r)
    this.head = { email: `head@${plan.domain}`, phone: this.nextPhone(true) }
    const made = await must(owner('POST', '/platform/schools', { name: plan.name, pack: plan.pack, features: plan.features, ...person, ...this.head }))
    this.id = made.id
    this.admin = await login(base, this.head.email, made.temporaryPassword)
    await this.post('/auth/change-password', { current: made.temporaryPassword, next: this.password })
    await this.put('/school', { name: plan.name, registrationNo: plan.reg, phone: plan.phone, email: `office@${plan.domain}`, address: plan.address })
    for (const [key, value] of Object.entries({ colour: plan.colour, openingBalance: plan.opening, ...plan.settings })) await this.put(`/settings/${key}`, { value })
    ;[this.year] = await this.get('/years')
    if (this.year.starts_on !== '2026-06-01') throw new Error('The dates of the sample schools are for 2026-27. Change them in sample/plans.ts first.')
    for (const [from, to, reason] of HOLIDAYS) { await this.post('/holidays', { from, to, reason }); this.holidays.push([from, to]) }
    if (plan.courses.length) await this.put('/structure/courses', { add: plan.courses })
    if (plan.own) {
      const { id } = await this.post('/structure/courses', { name: plan.own.name, pass: plan.own.pass })
      for (const [name, subjects] of plan.own.classes) await this.post(`/structure/courses/${id}/classes`, { name, subjects: subjects.map((s) => ({ name: s })) })
    }
  }

  /** Sections, then as many teachers as the lessons need, then who teaches what. */
  async teach() {
    const { plan, r } = this
    const { courses } = await this.get('/structure')
    for (const c of courses) for (const k of c.classes) {
      const place: Place = { level: levelOf(k.name), course: c.template_key ?? 'own', className: k.name }
      for (let i = 0; i < plan.sections(place); i++) {
        const { id } = await this.post('/batches', { name: 'ABC'[i], standardId: k.id, yearId: this.year.id })
        this.batches.push({ id, place, name: `${k.name} ${'ABC'[i]}`, subjects: k.subjects, students: [], teachers: new Map() })
      }
    }
    const week = plan.periods[2] * (7 - ((plan.settings.weeklyOff as string[] | undefined) ?? ['0']).length)
    // Up to Class 2 one teacher takes the section. From Class 3 each subject has its own.
    const jobs = this.batches.flatMap((b) => b.subjects.map((s) => ({ b, s, group: b.place.level <= 2 && !['Games', 'Arts'].includes(groupOf(s.name)) ? `own ${b.id}` : groupOf(s.name) })))
    const need = new Map<string, number>()
    for (const j of jobs) need.set(j.group, (need.get(j.group) ?? 0) + (NEED[groupOf(j.s.name)] ?? 3))
    for (const [group, periods] of need) for (let i = 0; i < Math.max(1, Math.ceil(periods / (week * 0.72))); i++) {
      const own = group.startsWith('own')
      await this.hire(['teacher'], own ? r.pick(['D.El.Ed.', 'B.Ed.', 'Montessori Training', 'B.A., B.Ed.']) : r.pick(TEACHES.find((t) => t[1] === group)![2]), group, own ? 1 : undefined)
    }
    for (const j of jobs) {
      const t = this.staff.filter((s) => s.group === j.group).sort((a, b) => a.load - b.load)[0]!
      t.load += NEED[groupOf(j.s.name)] ?? 3
      j.b.teachers.set(j.s.id, t.id)
    }
    const leads = new Set<string>()
    for (const b of this.batches) {
      const own = this.staff.find((s) => s.group === `own ${b.id}`)
      b.teacher = own?.id ?? [...b.teachers.values()].find((t) => !leads.has(t)) ?? [...b.teachers.values()][0]!
      leads.add(b.teacher)
    }
    await each(this.batches, async (b) => {
      await this.put(`/batches/${b.id}`, { name: b.name.slice(-1), classTeacherId: b.teacher })
      // One subject of one section is left without a teacher, as happens when somebody leaves.
      for (const [i, s] of b.subjects.entries()) if (!(b === this.batches.at(-1) && i === b.subjects.length - 1 && plan.pack !== 'small')) await this.put(`/batches/${b.id}/subjects/${s.id}`, { teacherId: b.teachers.get(s.id) })
        else b.teachers.delete(s.id)
    })
  }
  private async hire(roles: string[], qualification: string, group: string, woman?: number) {
    const w = worker(this.r, woman === undefined ? undefined : !!woman)
    const p = { ...w, email: this.mail(w), phone: this.nextPhone(true) }
    const { id, temporaryPassword: first } = await this.post('/staff', { ...p, qualification, roles })
    const made = { id, first: first as string, name: `${p.firstName} ${p.lastName}`, group, load: 0, email: p.email, phone: p.phone }
    this.staff.push(made)
    return made
  }

  async timetable() {
    const { plan, r } = this
    const [start, minutes, count] = plan.periods
    const clock = (n: number) => `${String(Math.floor(n / 60)).padStart(2, '0')}:${String(n % 60).padStart(2, '0')}`
    let at = Number(start.slice(0, 2)) * 60 + Number(start.slice(3))
    const periods: { name: string; startsAt: string; endsAt: string; isBreak: boolean }[] = []
    const put = (name: string, long: number, isBreak = false) => { periods.push({ name, startsAt: clock(at), endsAt: clock(at + long), isBreak }); at += long }
    put('Assembly', 15, true)
    for (let i = 1; i <= count; i++) { put(`Period ${i}`, minutes); if (i === 2) put('Short break', 10, true); if (i === Math.ceil(count / 2) + 1) put('Lunch', 40, true) }
    if (plan.pack === 'small') return
    await this.put('/timetable/periods', { periods })
    const tt = await this.get('/timetable')
    const teaching = tt.periods.filter((p: Any) => !p.is_break)
    const slots = teaching.length * tt.weekdays.length
    // The lessons of a week, shared out by how much each subject needs. A teacher is never in two rooms at once.
    const left = new Map(this.batches.map((b) => {
      const total = b.subjects.reduce((n, s) => n + (NEED[groupOf(s.name)] ?? 3), 0)
      return [b, new Map(b.subjects.map((s) => [s.id, ((NEED[groupOf(s.name)] ?? 3) * slots) / total]))]
    }))
    for (const day of tt.weekdays) {
      const list: { batchId: string; periodId: string; subjectId: string }[] = []
      const today = new Map<string, number>()
      for (const p of teaching) {
        const busy = new Set<string>()
        for (const b of r.shuffle(this.batches)) {
          const want = [...left.get(b)!].filter(([s]) => !busy.has(b.teachers.get(s) ?? '') && (today.get(b.id + s) ?? 0) < 2).sort((x, y) => y[1] - (today.get(b.id + y[0]) ?? 0) * 3 - (x[1] - (today.get(b.id + x[0]) ?? 0) * 3))[0]
          if (!want || want[1] < -1.5) continue
          left.get(b)!.set(want[0], want[1] - 1)
          today.set(b.id + want[0], (today.get(b.id + want[0]) ?? 0) + 1)
          if (b.teachers.has(want[0])) busy.add(b.teachers.get(want[0])!)
          list.push({ batchId: b.id, periodId: p.id, subjectId: want[0] })
        }
      }
      await this.put('/timetable/days', { weekdays: [day], slots: list })
    }
  }

  async admit(shared: Family[]) {
    const { plan, r } = this
    const families: Family[] = []
    const seq = new Map<number, number>()
    const wanted = this.batches.flatMap((b) => Array.from({ length: r.int(...plan.size) }, () => {
      const [level] = [b.place.level]
      const first = level <= Math.min(...this.batches.map((x) => x.place.level)) || level === 11
      const luck = r.next()
      // Most joined in an earlier year, some this June, and a few during the year.
      const joined = luck < 0.03 ? r.pick(['2026-07-06', '2026-08-03', '2026-09-07', '2026-11-02'])
        : first || luck < 0.17 ? add('2026-06-01', r.int(-25, 11)) : `${r.int(Math.max(2016, 2026 - (level >= 11 ? 1 : level + 2)), 2025)}-06-${String(r.int(8, 20)).padStart(2, '0')}`
      return { b, level, joined }
    })).sort((a, b) => a.joined.localeCompare(b.joined))
    const list = wanted.map(({ b, level, joined }) => {
      // Brothers and sisters share one parent, and so one login.
      const old = families.length > 20 && r.chance(0.14) ? r.pick(families) : undefined
      const f = old ?? shared.shift() ?? family(r, this.nextPhone(), r.pick(plan.areas), plan.city)
      if (!old) families.push(f)
      const yy = Number(joined.slice(2, 4))
      seq.set(yy, (seq.get(yy) ?? 0) + 1)
      return { b, level, joined, f, c: child(r, f), no: `${plan.prefix}${yy}-${String(seq.get(yy)).padStart(4, '0')}` }
    })
    // The child of a teacher: one login for work and for home.
    if (plan.pack === 'large') list.at(-1)!.f = { ...list.at(-1)!.f, phone: this.staff[0]!.phone }
    const hidden = new Set((plan.settings.admissionHidden as string[] | undefined) ?? [])
    await each(list, async ({ b, level, joined, f, c, no }) => {
      const details: Record<string, string> = {
        birthDate: `${2026 - (level + 5) - (r.chance(0.35) ? 1 : 0)}-${String(r.int(1, 12)).padStart(2, '0')}-${String(r.int(1, 28)).padStart(2, '0')}`, gender: c.gender, fatherName: f.father, fatherOccupation: f.fatherJob, motherName: f.mother, motherOccupation: f.motherJob,
        ...(joined > '2026-01-01' && level > 1 && !hidden.has('previousSchool') && { previousSchool: r.pick(['Sunrise Public School', 'Sri Vidya High School', 'Little Flower School', 'Government High School', 'New Era School']), previousClass: level === 11 ? 'Class 10' : `Class ${level - 1}`, previousBoard: r.pick(['CBSE', 'State Board', 'State Board', 'ICSE']) }),
        ...(plan.settings.customFields ? { own_house01: r.pick(['Red', 'Blue', 'Green', 'Yellow']) } : {}),
      }
      const { id } = await this.post('/students', { firstName: c.firstName, lastName: c.lastName, admissionNo: no, phone: f.phone, address: f.address, joinedOn: joined, details, batchId: b.id })
      const s: Student = { id, f, no, level, joined, isNew: joined > '2026-01-01', from: joined > FIRST_DAY ? joined : FIRST_DAY, to: '9999-12-31', ability: within(0.66 + bell(r) * 0.55, 0.2, 0.97), away: r.chance(0.06) ? 0.24 : 0.02 + r.next() * 0.07, batch: b }
      b.students.push(s)
      this.students.push(s)
    }, 4)
    this.students.sort((a, b) => a.no.localeCompare(b.no))
    // Two children change section during the year, where there are two sections.
    for (const b of this.batches.filter((x) => x.name.endsWith(' B')).slice(0, 2)) {
      const to = this.batches.find((x) => x.name === b.name.replace(/B$/, 'A'))!
      const s = b.students.find((x) => x.from === FIRST_DAY)!
      await this.post(`/students/${s.id}/section`, { batchId: to.id, from: '2026-08-03' })
      s.moved = { was: b, on: '2026-08-03' }
      s.batch = to
      b.students.splice(b.students.indexOf(s), 1)
      to.students.push(s)
    }
    await each(this.batches, async (b) => {
      const open = b.subjects.filter((s) => s.is_elective)
      if (!open.length || !b.students.length) return
      await this.put(`/students/electives/${b.id}`, { choices: b.students.map((s) => ({ studentId: s.id, subjectIds: electives(r, b.place, open.map((x) => x.name)).map((n) => open.find((x) => x.name === n)!.id) })) })
    })
    for (let i = 0; i < 12; i++) {
      const f = family(r, this.nextPhone(), r.pick(plan.areas), plan.city)
      const y = r.int(2023, 2025)
      const c = child(r, f)
      await this.post('/students/past', { firstName: c.firstName, lastName: c.lastName, admissionNo: `${plan.prefix}${String(y - 7).slice(2)}-9${String(i).padStart(3, '0')}`, phone: f.phone, address: f.address, joinedOn: `${y - 7}-06-12`, exitedOn: `${y}-04-${r.int(15, 28)}`, tcNo: `TC/${y}/${r.int(11, 180)}`, exitReason: r.pick(['Completed the final class', 'Completed the final class', 'Family moved to another city', 'Joined another school']) })
    }
  }

  async buses() {
    const { plan, r } = this
    if (!plan.routes.length) return
    await this.hire(['transport_manager'], 'B.Com.', 'transport', 0)
    for (const [i, route] of plan.routes.entries()) {
      const driver = await this.hire(['driver'], 'Heavy vehicle licence', 'driver', 0)
      const attendant = await this.hire(['attendant'], '', 'attendant', 1)
      const seats = plan.pack === 'large' ? r.pick([32, 40, 48]) : 26
      const { id: vehicleId } = await this.post('/transport/vehicles', { name: `Bus ${i + 1}`, plate: `TS ${String(r.int(1, 36)).padStart(2, '0')} ZZ ${r.int(1001, 9899)}`, capacity: seats, driverId: driver.id, attendantId: attendant.id, insuranceUntil: add(this.today, i ? r.int(60, 330) : 12), fitnessUntil: add(this.today, r.int(80, 600)), pollutionUntil: add(this.today, r.int(20, 170)) })
      const { id } = await this.post('/transport/routes', { name: route.name, vehicleId })
      const stops: [string, string][] = []
      const minute = (t: string, n: number) => { const m = Number(t.slice(0, 2)) * 60 + Number(t.slice(3)) + n; return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}` }
      for (const [j, [name, lat, lng, monthly]] of route.stops.entries()) stops.push([name, (await this.post(`/transport/routes/${id}/stops`, { name, monthlyPaise: monthly * 100, oneWayPaise: Math.round(monthly * 0.6) * 100, place: `${lat}, ${lng}`, morningAt: minute(route.morning, 10 + j * 12), eveningAt: minute(route.evening, 15 + (route.stops.length - 1 - j) * 12) })).id])
      let free = seats - 3
      for (const s of this.students) {
        const stop = stops.find(([name]) => name === s.f.area)
        if (!stop || free <= 0 || s.level < -1 || !r.chance(0.5)) continue
        free--
        await this.put(`/transport/students/${s.id}`, { stopId: stop[1], mode: r.chance(0.85) ? 'both' : r.pick(['pickup', 'drop']), from: r.chance(0.9) ? s.from : (s.from > '2026-09-16' ? s.from : '2026-09-16') })
      }
      if (i === 0) { const next = this.days(add(this.today, 1), add(this.today, 20))[0]!; await this.put(`/transport/routes/${id}/day`, { date: next, trip: 'morning', delayMinutes: 20, note: 'Road work on the way' }) }
    }
  }

  async money(base: string) {
    const { plan, r, today } = this
    const desk = await this.hire(['accountant'], 'M.Com.', 'accountant')
    // The accountant enters what is recent. Only the head may enter older money.
    const accountant = await firstLogin(base, desk.email, desk.first, this.password)
    const recent = add(today, -Number(plan.settings.entryLateDays ?? 7))
    const enter = (on: string, path: string, body: object) => must((on >= recent ? accountant : this.admin)('POST', path, body))
    const groups = new Map<string, { fee: Fee; pay: [string, number][]; ids: string[] }>()
    for (const fee of plan.fees) for (const b of this.batches) if (fee.for(b.place)) {
      const pay = fee.pay.map(([on, f]): [string, number] => [on, f(b.place)])
      const key = fee.name + JSON.stringify(pay)
      if (!groups.has(key)) groups.set(key, { fee, pay, ids: [] })
      groups.get(key)!.ids.push(b.id)
    }
    for (const g of groups.values()) await this.post('/fees/items', { name: g.fee.name, applies: g.fee.applies, batchIds: g.ids, instalments: g.pay.map(([dueOn, n]) => ({ dueOn, amountPaise: n * 100 })) })
    const chosen = plan.fees.filter((f) => f.applies === 'chosen')
    for (const b of chosen.length ? this.batches : []) {
      const { items } = await this.get(`/fees/items?batch=${b.id}`)
      for (const f of chosen) { const item = items.find((i: Any) => i.name === f.name); if (item) await each(b.students.filter(() => r.chance(f.share!)), (s) => this.put(`/fees/students/${s.id}/items/${item.id}`, { on: true })) }
    }

    const byFamily = Map.groupBy(this.students, (s) => s.f.phone)
    const leaving = new Map(r.shuffle(this.students.filter((s) => s.from === FIRST_DAY && !s.moved)).slice(0, plan.pack === 'small' ? 2 : 5).map((s, i) => [s, ['2026-07-31', '2026-08-28', '2026-09-30', '2026-10-30', '2026-11-30'][i]!]))
    type Pay = { s: Student; on: string; parts: { chargeId: string; amountPaise: number }[]; late?: string; mode: string }
    const plans: Pay[] = []
    const mode = () => { const n = r.next(); return plan.salary > 1 ? (n < 0.5 ? 'upi' : n < 0.8 ? 'bank' : n < 0.92 ? 'cheque' : 'cash') : n < 0.5 ? 'cash' : n < 0.93 ? 'upi' : 'bank' }
    await each(this.students, async (s) => {
      let { charges } = await this.get(`/fees/students/${s.id}`)
      const main = charges.filter((c: Any) => /tuition|monthly fee|yearly fee|college fee/i.test(c.name))
      const younger = byFamily.get(s.f.phone)!.indexOf(s) > 0
      const luck = r.next()
      const cut = younger ? ['discount', 10, 'Brother or sister in the same school'] : luck < 0.03 ? ['discount', 15, 'Merit scholarship'] : luck < 0.045 ? ['waiver', 50, 'Financial difficulty, approved by the head'] : null
      if (cut && !leaving.has(s)) {
        await this.post(`/fees/students/${s.id}/reductions`, { kind: cut[0], percent: cut[1], chargeIds: main.map((c: Any) => c.id), reason: cut[2] })
        ;({ charges } = await this.get(`/fees/students/${s.id}`))
      }
      const until = leaving.get(s)
      const owing = charges.filter((c: Any) => c.due_paise > 0)
      const dates = [...Map.groupBy<string, Any>(owing, (c) => c.due_on)].map(([due, list]) => ({ due, list })).sort((a, b) => a.due.localeCompare(b.due))
      const kind = until ? 0 : r.next()
      const usual = mode()
      const day = (due: string, late: number) => { let d = add(due, late); if (d < s.joined) d = s.joined; if (d < '2026-06-01') d = '2026-06-01'; return d > today ? today : d }
      const whole = (list: Any[]) => list.map((c) => ({ chargeId: c.id, amountPaise: c.due_paise }))
      if (kind > 0.95) return // Has paid nothing yet.
      if (kind > 0.9) return void plans.push({ s, on: day('2026-06-10', r.int(0, 25)), parts: whole(owing), mode: usual }) // The whole year at once.
      const past = dates.filter((d) => d.due <= (until ?? (kind < 0.35 ? add(today, 5) : today)))
      const stop = kind < 0.62 ? past.length : kind < 0.78 ? past.length - 1 : Math.ceil(past.length / 2)
      for (const [i, d] of past.entries()) {
        if (i > stop || (i === stop && kind < 0.62)) break
        if (i === stop) {
          // Part of the next one.
          const c = d.list[0]
          if (kind < 0.86 && c.due_paise > 100_000) plans.push({ s, on: day(d.due, r.int(5, 30)), parts: [{ chargeId: c.id, amountPaise: Math.round(c.due_paise / 200_000) * 100_000 }], mode: usual })
          break
        }
        const on = until ? day(d.due, 0) : day(d.due, kind < 0.45 ? r.int(-6, 4) : r.int(0, 28))
        const late = plan.settings.lateFee === 'once' && d.list.length === 1 && on > add(d.due, plan.settings.lateFeeGrace as number) && r.chance(0.7)
        plans.push({ s, on, parts: whole(d.list), mode: r.chance(0.85) ? usual : mode(), ...(late && { late: d.list[0].id }) })
      }
    })
    // In the order of their dates, so that receipt numbers run on as they would have.
    const receipts: { id: string; mode: string; on: string }[] = []
    for (const p of plans.filter((x) => x.parts.length).sort((a, b) => a.on.localeCompare(b.on))) {
      const total = p.parts.reduce((n, x) => n + x.amountPaise, 0) + (p.late ? (plan.settings.lateFeeAmount as number) * 100 : 0)
      const reference = p.mode === 'upi' ? `UPI ${r.int(100_000, 999_999)}${r.int(100_000, 999_999)}` : p.mode === 'cheque' ? `Cheque ${r.int(100_000, 999_999)}` : p.mode === 'bank' ? `NEFT ${r.int(10_000_000, 99_999_999)}` : ''
      const { id } = await enter(p.on, '/payments', { studentId: p.s.id, amountPaise: total, mode: p.mode, paidOn: p.on, reference, requestKey: randomUUID(), parts: p.parts, lateFor: p.late ? [p.late] : [] })
      if (!leaving.has(p.s)) receipts.push({ id, mode: p.mode, on: p.on })
    }
    for (const x of new Set([...receipts.filter((x) => x.mode === 'cheque').slice(-2), ...receipts.slice(-9, -8)])) await this.post(`/payments/${x.id}/reverse`, { reason: x.mode === 'cheque' ? 'The bank returned the cheque' : 'Entered for the wrong student' })
    for (const [i, [s, on]] of [...leaving].entries()) {
      await this.post(`/students/${s.id}/exit`, { on, tcNo: `TC/2026/${String(i + 1).padStart(3, '0')}`, reason: r.pick(['Family moved to another city', 'Joined a school nearer home', 'Father transferred']) })
      s.to = on
    }

    // What the school spent, and salaries up to last month.
    const months = ['2026-06', '2026-07', '2026-08', '2026-09', '2026-10', '2026-11', '2026-12'].filter((m) => `${m}-01` <= today)
    const spend: { on: string; path: string; body: object }[] = plan.once.map(([category, paidTo, amount, on]) => ({ on, path: 'expenses', body: { category, paidTo, amountPaise: amount * 100, mode: amount > 50_000 ? 'bank' : r.pick(['upi', 'cash']) } }))
    for (const m of months) for (const [i, [category, paidTo, amount]] of plan.monthly.entries()) spend.push({ on: `${m}-${String(3 + i * 3).padStart(2, '0')}`, path: 'expenses', body: { category, paidTo, amountPaise: (/rent|loan|internet/i.test(category) ? amount : Math.round(amount * (0.85 + r.next() * 0.3))) * 100, mode: r.pick(['bank', 'upi']) } })
    const pay = new Map(this.staff.map((s) => [s.id, Math.round(((s.group === 'attendant' ? 12_000 : s.group === 'driver' ? 19_000 : s.group === 'transport' || s.group === 'accountant' ? 28_000 : s.group.startsWith('own') ? 24_000 : r.int(28, 42) * 1000) * plan.salary) / 500) * 500]))
    for (const [i, m] of months.entries()) if (months[i + 1]) for (const s of this.staff) spend.push({ on: `${months[i + 1]}-0${r.int(1, 5)}`, path: 'salaries', body: { staffId: s.id, month: m, amountPaise: pay.get(s.id)! * 100, mode: 'bank' } })
    for (const x of spend.filter((x) => x.on <= today).sort((a, b) => a.on.localeCompare(b.on))) await enter(x.on, `/accounts/${x.path}`, { ...x.body, paidOn: x.on, requestKey: randomUUID() })
  }

  async attendance() {
    const { r, today } = this
    const sessions = (this.plan.settings.sessionsPerDay as number | undefined) ?? 1
    const days = this.days(FIRST_DAY, today)
    const ill = new Map(this.students.map((s) => [s, r.chance(0.3) ? [r.pick(days), r.int(2, 6)] as const : null]))
    const absent = (s: Student, d: string) => { const i = ill.get(s); return (i && d >= i[0] && d < add(i[0], i[1])) || r.chance(s.away * (weekday(d) === 1 ? 1.5 : 1)) }
    // Today's register is still open in every third section.
    const work = this.batches.flatMap((b, i) => days.filter((d) => d < today || i % 3).map((d) => ({ b, d })))
    await each(work, async ({ b, d }) => {
      const here = this.students.filter((s) => (s.moved && d < s.moved.on ? s.moved.was : s.batch) === b && d >= s.from && d <= s.to)
      if (!here.length) return
      const away = here.filter((s) => absent(s, d)).map((s) => s.id)
      for (let number = 1; number <= sessions; number++) await this.put(`/attendance/${b.id}/roll-call`, { date: d, number, absent: number === 1 ? away : [...new Set([...away, ...here.filter(() => r.chance(0.01)).map((s) => s.id)])] })
    })
    const everyone = (await this.get('/staff-attendance')).staff.map((s: Any) => s.id)
    for (const d of days) await this.put('/staff-attendance', { date: d, marks: everyone.map((staffId: string) => { const n = r.next(); const status = n < 0.95 ? 'present' : n < 0.965 ? 'half' : n < 0.99 ? 'leave' : 'absent'; return { staffId, status, remarks: status === 'leave' ? r.pick(['Sick leave', 'Casual leave', 'Family function']) : '' } }) })
  }

  async exams() {
    const { plan, r } = this
    const batches = this.batches.filter((b) => b.place.level >= 1 && b.students.length)
    const by = new Map(this.students.map((s) => [s.id, s]))
    for (const x of plan.exams) {
      const { id } = await this.post('/exams', { name: x.name, weight: x.weight, batchIds: batches.map((b) => b.id), theoryMax: x.theory, internalMax: x.internal })
      if (x.state === 'open') continue
      const { papers } = await this.get(`/exams/${id}`)
      const easy = new Map<string, number>()
      await each(papers, async (p: Any, i) => {
        if (x.state === 'part' && i % 4 === 3) return
        const { list } = await this.get(`/exams/papers/${p.id}`)
        if (!list.length) return
        if (!easy.has(p.subject)) easy.set(p.subject, /math|physics|chem/i.test(p.subject) ? -0.07 : /art|physical|vocational|well/i.test(p.subject) ? 0.15 : 0.02)
        await this.put(`/exams/papers/${p.id}/marks`, { marks: list.map((m: Any) => {
          const n = r.next()
          if (n < 0.012) return { studentId: m.id, status: n < 0.009 ? 'absent' : 'excused', theory: 0, internal: 0 }
          const skill = within((by.get(m.id)?.ability ?? 0.6) + easy.get(p.subject)! + bell(r) * 0.22, 0.08, 1)
          return { studentId: m.id, status: 'present', theory: Math.round(p.theory_max * skill), internal: Math.round(p.internal_max * within(skill + 0.14, 0.35, 1)) }
        }) })
      })
      if (x.state !== 'published') continue
      await each(batches, async (b, i) => {
        for (const s of b.students.slice(0, 5)) if (s.to > this.today) await this.put('/reports/remark', { batchId: b.id, examId: id, studentId: s.id, remark: s.ability > 0.8 ? r.pick(['Excellent work. Keep it up.', 'Very good in all subjects and helps others in class.']) : s.ability > 0.55 ? r.pick(['Good progress. More practice in Mathematics will help.', 'Regular and attentive. Can aim higher.']) : r.pick(['Needs daily practice at home. Please meet the class teacher.', 'Can do much better with regular study.']) })
        // One section is still waiting for the head.
        if (i !== 1) await this.post('/reports/publish', { batchId: b.id, examId: id })
      })
    }
  }

  /** Question banks and tests. Those of the sections in `sat` are taken later, by their students. */
  async tests() {
    if (this.plan.pack === 'small') return
    const { r } = this
    const done = new Set<string>()
    for (const b of this.batches) for (const s of b.subjects) {
      const bank = BANKS.find((x) => x.subject.test(s.name) && b.place.level >= x.from && b.place.level <= x.to)
      if (!bank || done.has(s.id)) continue
      done.add(s.id)
      const { id } = await this.post(`/syllabus/${s.id}/chapters`, { title: bank.chapter })
      await this.post(`/syllabus/chapters/${id}/questions`, { questions: bank.questions.map(([body, options, marks]) => { const mixed = r.shuffle(options); return { body, options: mixed, answer: mixed.indexOf(options[0]!), marks: marks ?? 1 } }) })
      const same = this.batches.filter((x) => x.subjects.some((y) => y.id === s.id))
      const questionIds = (await this.get(`/syllabus/${s.id}`)).chapters[0].questions.map((q: Any) => q.id)
      if (done.size % 2) await this.post('/tests', { subjectId: s.id, batchIds: same.map((x) => x.id), title: `${bank.chapter}: quick test`, lastDate: add(this.today, r.pick([0, 2, 4, 7])), questionIds })
    }
  }
  /** The first sections of Classes 8 to 11 get student logins. */
  sat = () => this.batches.filter((b) => b.place.level >= 8 && b.name.endsWith(' A')).slice(0, 2)
  async logins() {
    if (this.plan.pack === 'small') return
    for (const b of this.sat()) await this.post('/students/logins', { batchId: b.id })
  }

  /** What families and staff did themselves. Needs the shared password to be set. */
  async people(base: string) {
    const { plan, r, today } = this
    for (const body of plan.notices) await this.post('/diary', { body })
    for (const b of this.batches.filter((_, i) => i % 2 === 0)) await this.post('/diary', { batchId: b.id, body: b.place.level < 1 ? r.pick(['Please send a napkin and a spare set of clothes tomorrow.', 'We learnt a new rhyme today. Please sing it with your child.']) : r.pick(['Homework: finish the exercise at the end of the lesson and revise for a short test on Monday.', 'Please cover the notebooks and write the name on each.', 'Tomorrow we have a class activity. Bring colour pencils and a chart.', 'Notebooks will be checked on Friday. Please complete all pending work.']) })
    const family = r.shuffle(this.students.filter((s) => s.to > today)).slice(0, 10)
    const next = this.days(add(today, 1), add(today, 40))
    for (const [i, s] of family.entries()) {
      const parent = await login(base, s.f.phone, this.password)
      if (i % 2) await must(parent('POST', `/my/${s.id}/diary`, { body: r.pick(['Thank you. We will take care of it.', 'My child was not well yesterday, so the homework is not complete. We will finish it by tomorrow.', 'Can I meet the class teacher this Saturday?', 'Please let us know the date of the next parents’ meeting.']) }))
      if (i % 3 === 0) await must(parent('POST', `/my/${s.id}/leave`, { from: next[i]!, to: next[i + 1]!, reason: r.pick(['Family function', 'Going to our village', 'Doctor’s appointment']) }))
      // Parents can fill in only what the school has left empty. It waits for the office to accept it.
      if (i % 5 === 1) await must(parent('POST', `/my/${s.id}/details`, { values: { email: `${s.f.father.split(' ')[0]!.toLowerCase()}.${s.f.last.toLowerCase()}@family.test`, identificationMark: r.pick(['A mole on the left hand', 'A small scar on the right knee']) } }))
    }
    if (plan.pack === 'small') return
    for (const b of this.sat()) for (const s of b.students.filter((x) => x.to > today)) {
      if (!r.chance(0.75)) continue
      const me = await login(base, s.login!, this.password)
      const { tests } = await must(me('GET', `/my/${s.id}/tests`)).then((t: Any) => ({ tests: Array.isArray(t) ? t : t.tests }))
      for (const t of tests) {
        const full = await must(me('GET', `/my/${s.id}/tests/${t.id}`))
        await must(me('POST', `/my/${s.id}/tests/${t.id}`, { answers: full.questions.map((q: Any) => (r.chance(0.04) ? null : r.int(0, q.options.length - 1))) }))
      }
      if (r.chance(0.1)) await must(me('POST', `/my/${s.id}/diary`, { body: 'I have a doubt in the last lesson. Can you explain it again tomorrow?' }))
    }
    // A teacher who stands in for the head, and one who may also see all fees.
    const [one, two] = this.staff.filter((s) => s.group === 'English' || s.group === 'Mathematics')
    await this.put(`/permissions/people/${one!.id}/full`, { startsAt: null, endsAt: new Date(Date.now() + 5 * 86_400_000).toISOString() })
    await this.put(`/permissions/people/${two!.id}/areas`, { startsAt: null, endsAt: null, areas: { fees: 'view' } })
    if (plan.pack === 'large') await this.post(`/students/${family[9]!.id}/ask-reset`)
  }
}

async function sample() {
  const url = process.env.OWNER_DATABASE_URL
  if (!url || !process.env.DATABASE_URL) throw new Error('Set OWNER_DATABASE_URL and DATABASE_URL')
  const password = newPassword.parse(process.env.SAMPLE_PASSWORD || temporaryPassword() + temporaryPassword())
  const db = new pg.Client({ connectionString: url })
  await db.connect()
  if ((await db.query('select 1 from schools where name = any($1) limit 1', [PLANS.map((p) => p.name)])).rowCount) throw new Error('The sample schools are already here. Delete them in the app first: Schools, then the school, then Delete.')
  const { today, since } = (await db.query(`select (now() at time zone 'Asia/Kolkata')::date::text as today, now() as since`)).rows[0]
  const app = await createApp()
  await app.listen(0)
  const base = (await app.getUrl()).replace('[::1]', 'localhost')
  // Schools are added by a platform owner. This one is only for the script, and can never log in afterwards.
  const setup = 'sample-setup@adyasetu.test'
  const once = temporaryPassword() + temporaryPassword()
  await db.query(`insert into users (email, password_hash, is_platform_owner, must_change_password) values ($1, $2, true, false)
    on conflict (email) do update set password_hash = excluded.password_hash, is_platform_owner = true`, [setup, await hashPassword(once)])
  const lines: string[] = []
  const began = Date.now()
  const say = (text: string) => console.log(`${String(Math.round((Date.now() - began) / 1000)).padStart(4)}s  ${text}`)
  try {
    const owner = await login(base, setup, once)
    // Numbers of one pattern. They are not known to belong to anybody, but do not call them.
    let [homes, desks] = [20_000, 60_000]
    const phone = (staff?: boolean) => `80000${staff ? ++desks : ++homes}`
    const hash = await hashPassword(password)
    const shared: Family[] = []
    let both = ''
    for (const [i, plan] of PLANS.entries()) {
      const s = new School(plan, rng(2027 + i), today, phone, password)
      await s.open(owner, base)
      await s.teach()
      await s.timetable()
      // One family has children in two schools, with one login.
      await s.admit(i === 1 ? shared.splice(0, 1) : [])
      if (i === 0) { shared.push(s.students.find((x) => !x.isNew && x.from <= FIRST_DAY)!.f); both = shared[0]!.phone }
      if (i === 1) lines.push(`People with two parts\n  Parent with children in two schools   ${both}\n  Teacher who is also a parent          ${s.staff[0]!.email}`)
      say(`${plan.name}: ${s.students.length} students, ${s.batches.length} sections`)
      await s.buses()
      await s.money(base)
      say('  fees, payments, expenses and salaries')
      await s.attendance()
      say('  attendance')
      await s.exams()
      await s.tests()
      await s.logins()
      // Only people this run added, never someone who was here before.
      await db.query(`update users u set password_hash = $1, must_change_password = false where u.created_at >= $2 and u.id in (
        select user_id from staff where school_id = $3 union select user_id from guardians where school_id = $3 union select user_id from students where school_id = $3 and user_id is not null)`, [hash, since, s.id])
      const names = new Map((await db.query('select c.id, u.username from students c join users u on u.id = c.user_id where c.school_id = $1', [s.id])).rows.map((x) => [x.id, x.username]))
      for (const x of s.students) x.login = names.get(x.id)
      await s.people(base)
      say('  exams, tests, messages')
      const of = (group: string) => s.staff.find((x) => x.group === group)?.email ?? 'none'
      const student = s.students.find((x) => x.login && x.to > today && x.f.phone !== shared[0]?.phone && x.f.phone !== both)
      lines.push(`${plan.name}\n  Head        ${s.head.email}\n  Teacher     ${s.staff.find((x) => x.id === s.batches.at(-1)!.teacher)!.email} (class teacher of ${s.batches.at(-1)!.name})\n  Accountant  ${of('accountant')}\n  Transport   ${of('transport')}\n  Driver      ${of('driver')}\n  Parent      ${student?.f.phone ?? s.students.find((x) => x.to > today)!.f.phone}\n  Student     ${student?.login?.toUpperCase() ?? 'none'}`)
    }
    const next = (n: number) => { let d = add(today, n); while (weekday(d) === 0) d = add(d, 1); return d }
    const visitor = await client(base)
    for (const e of [{ kind: 'demo', name: 'Srinivas Rao', email: 'office@brightfuture.test', school: 'Bright Future School', city: 'Warangal', on: next(3), at: '11:00' }, { kind: 'demo', name: 'Fatima Begum', email: 'principal@crescent.test', school: 'Crescent Model School', city: 'Hyderabad', on: next(4), at: '15:30' }, { kind: 'message', name: 'Anil Kumar', school: 'Green Meadows School', city: 'Nalgonda', message: 'We have 450 students up to Class 10. Please tell us how we can start from the next academic year.' }])
      await must(visitor('POST', '/public/enquiries', { ...e, phone: phone() }))
  } finally {
    await db.query('update users set is_platform_owner = false, password_hash = $2 where email = $1', [setup, await hashPassword(randomUUID())])
    await db.query('delete from sessions where user_id in (select id from users where email = $1)', [setup])
    await app.close()
    await db.end()
  }
  say('Ready.')
  console.log(`\n${lines.join('\n\n')}\n\nEvery login above uses this password: ${password}\nKeep it to yourself: it opens all six sample schools.`)
}

if (process.argv[1]?.endsWith('sample.js')) await sample()
