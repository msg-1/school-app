import { Injectable } from '@nestjs/common'
import { audit } from '../audit/audit.service.js'
import type { SchoolCtx } from '../common/context.js'
import { Db, type Tx } from '../common/db.js'
import { AppError, notFound } from '../common/errors.js'
import { notify, unnotify } from '../diary/notifications.js'
import { SettingsService } from '../settings/settings.service.js'
import { StudentsRepository } from '../students/students.repository.js'
import { AttendanceRepository, type StaffMark } from './attendance.repository.js'

export type DayMark = 'present' | 'half' | 'absent'
export const dayMark = (m: { present: number; held: number }): DayMark => (m.present === 0 ? 'absent' : m.present < m.held ? 'half' : 'present')

const addDays = (d: string, n: number) => new Date(Date.parse(d) + n * 86_400_000).toISOString().slice(0, 10)
const weekday = (d: string) => String(new Date(d).getUTCDay())
export const nice = (d: string) => new Date(d).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', timeZone: 'UTC' })

/** '2026-12' gives its first and last day. */
export function monthDays(month: string) {
  const from = `${month}-01`
  const [y, m] = month.split('-').map(Number) as [number, number]
  const count = new Date(Date.UTC(y, m, 0)).getUTCDate()
  return Array.from({ length: count }, (_, i) => addDays(from, i))
}

@Injectable()
export class AttendanceService {
  constructor(private db: Db, private repo: AttendanceRepository, private students: StudentsRepository, private settings: SettingsService) {}

  /** Someone who may see every section may still take attendance in their own, when one of their roles says so. */
  private async canTake(q: Tx, ctx: SchoolCtx, batchId: string) {
    return ctx.access.attendance !== 'view' || (ctx.owns.includes('attendance') && (await this.repo.batches(q, ctx.staffId)).some((b) => b.id === batchId))
  }
  private ownOnly = (ctx: SchoolCtx) => (ctx.access.attendance === 'own' ? ctx.staffId : null)

  /** Why there is no school on each day of the range: a holiday's reason or 'Weekly off'. School days are left out. */
  async daysOff(q: Tx, days: string[]) {
    // Each day follows the rule of that day, so a new weekly day off leaves past weeks as they were.
    const off = await this.settings.over(q, 'weeklyOff')
    const holidays = await this.repo.holidays(q, days[0]!, days.at(-1)!)
    const reason = (d: string) => holidays.find((h) => h.from_date <= d && d <= h.to_date)?.reason ?? ((off(d) as string[]).includes(weekday(d)) ? 'Weekly off' : null)
    return Object.fromEntries(days.map((d) => [d, reason(d)]).filter(([, r]) => r)) as Record<string, string>
  }

  sections(ctx: SchoolCtx) {
    return this.db.tx(ctx, (q) => this.repo.batches(q, this.ownOnly(ctx)))
  }

  register(ctx: SchoolCtx, batchId: string, month: string) {
    return this.db.tx(ctx, async (q) => {
      const b = await this.batch(q, ctx, batchId, true)
      const days = monthDays(month)
      const [from, to] = [days[0]!, days.at(-1)!]
      const s = await this.settings.values(q)
      const marks = await this.repo.marks(q, batchId, from, to)
      const byStudent = Map.groupBy(marks, (m) => m.student_id)
      return {
        section: b.section, today: await this.repo.today(q), low: s.lowAttendance, sessionsPerDay: s.sessionsPerDay,
        canTake: b.status === 'current' && await this.canTake(q, ctx, batchId), lateDays: ctx.access.attendance === 'edit' ? null : s.attendanceLateDays,
        days, off: await this.daysOff(q, days), yearFrom: b.starts_on, yearTo: b.ends_on,
        sessions: (await this.repo.sessions(q, batchId, from, to)).map((x) => ({ date: x.date, by: x.taken_by ?? 'Former staff', cover: x.is_cover })),
        students: (await this.repo.enrolled(q, batchId, from, to)).map((c) => {
          const mine = byStudent.get(c.id) ?? []
          const held = mine.reduce((n, m) => n + m.held, 0)
          return {
            ...c, marks: Object.fromEntries(mine.map((m) => [m.date, dayMark(m)])),
            percent: held ? Math.round((mine.reduce((n, m) => n + m.present, 0) / held) * 100) : null,
          }
        }),
      }
    })
  }

  /** Everyone starts as present, except those whose parents sent a leave notice. */
  rollCall(ctx: SchoolCtx, batchId: string, date: string, number: number) {
    return this.db.tx(ctx, async (q) => {
      const b = await this.check(q, ctx, batchId, date, number)
      const students = await this.repo.enrolled(q, batchId, date, date)
      const leave = new Map((await this.repo.leave(q, students.map((s) => s.id), date)).map((l) => [l.student_id, l.reason]))
      const session = (await this.repo.sessions(q, batchId, date, date)).find((s) => s.number === number)
      const saved = session && new Map((await this.repo.sessionMarks(q, session.id)).map((m) => [m.student_id, m.is_present]))
      return {
        section: b.section, saved: session ? { by: session.taken_by, at: session.saved_at } : null,
        students: students.map((s) => ({ id: s.id, name: s.name, leave: leave.get(s.id) ?? null, present: saved?.get(s.id) ?? !leave.has(s.id) })),
      }
    })
  }

  take(ctx: SchoolCtx, batchId: string, date: string, number: number, absent: string[], listed?: string[]) {
    return this.db.tx(ctx, async (q) => {
      const b = await this.check(q, ctx, batchId, date, number)
      await this.repo.hold(q, batchId)
      const students = await this.repo.enrolled(q, batchId, date, date)
      if (!students.length) throw new AppError(409, 'NO_STUDENTS', 'Nobody was in this section on that day.')
      const known = new Set(students.map((s) => s.id))
      if (absent.some((id) => !known.has(id)) || (listed && (listed.length !== known.size || listed.some((id) => !known.has(id))))) throw new AppError(409, 'LIST_CHANGED', 'The student list has changed. Close this and open it again.')
      const marks = students.map((s) => ({ id: s.id as string, present: !absent.includes(s.id) }))
      const old = (await this.repo.sessions(q, batchId, date, date)).find((s) => s.number === number)
      const before = old ? await this.repo.sessionMarks(q, old.id) : []
      await this.repo.save(q, ctx.schoolId, batchId, date, number, ctx.userId, !!b.class_teacher_id && b.class_teacher_id !== ctx.staffId, marks)
      const names = (ids: string[]) => students.filter((s) => ids.includes(s.id)).map((s) => s.name)
      await audit(q, ctx, old ? 'corrected' : 'took', 'attendance', batchId,
        old ? { absent: names(before.filter((m) => !m.is_present).map((m) => m.student_id)) } : null,
        { section: b.section, date, ...(number > 1 && { session: number }), absent: names(absent) })
      await this.tellParents(q, ctx.schoolId, date, marks, new Map(students.map((s) => [s.id, s.name])))
    })
  }
  /** Absence alerts, once per day. A correction to present takes the alert back. Parents who sent leave already know. */
  private async tellParents(q: Tx, schoolId: string, date: string, marks: { id: string; present: boolean }[], names: Map<string, string>) {
    const ref = (id: string) => `${id}/${date}`
    // With several sessions a day, an absence in another one still counts.
    const absent = new Set(await this.repo.absentOn(q, marks.map((m) => m.id), date))
    await unnotify(q, 'absence', marks.filter((m) => !absent.has(m.id)).map((m) => ref(m.id)))
    const away = marks.filter((m) => !m.present).map((m) => m.id)
    const known = new Set((await this.repo.leave(q, away, date)).map((l) => l.student_id))
    const parents = await this.students.parentsOf(q, away.filter((id) => !known.has(id)))
    for (const [id, list] of Map.groupBy(parents, (p) => p.student_id))
      await notify(q, schoolId, list.map((p) => p.user_id), 'absence', ref(id), `${names.get(id)} was marked absent on ${nice(date)}.`, `/my/attendance?child=${id}`)
  }

  private async batch(q: Tx, ctx: SchoolCtx, id: string, passed = false) {
    const b = (await this.repo.batches(q, this.ownOnly(ctx), passed)).find((x) => x.id === id)
    if (!b) throw notFound('section')
    return b
  }
  private async check(q: Tx, ctx: SchoolCtx, batchId: string, date: string, number: number) {
    const b = await this.batch(q, ctx, batchId)
    if (!(await this.canTake(q, ctx, batchId))) throw new AppError(403, 'NOT_ALLOWED', 'Your role can see attendance but not take it.')
    const today = await this.repo.today(q)
    const s = await this.settings.values(q)
    if (date > today) throw new AppError(409, 'TOO_EARLY', 'You cannot take attendance for a day that has not come yet.')
    if (date < b.starts_on || date > b.ends_on) throw new AppError(409, 'OUT_OF_YEAR', 'This day is outside the academic year.')
    if (ctx.access.attendance !== 'edit' && date < addDays(today, -s.attendanceLateDays))
      throw new AppError(403, 'TOO_LATE', 'It is too late to change this day. Ask the head to correct it.')
    if (number > s.sessionsPerDay) throw new AppError(409, 'NO_SESSION', 'Your school does not take attendance that many times a day.')
    const off = (await this.daysOff(q, [date]))[date]
    if (off) throw new AppError(409, 'DAY_OFF', off === 'Weekly off' ? 'This is a weekly day off.' : `This day is a holiday: ${off}. If school was open, change the holiday first.`)
    return b
  }

  summary(ctx: SchoolCtx, date: string | null) {
    return this.db.tx(ctx, async (q) => {
      const on = date ?? (await this.repo.today(q))
      return { date: on, off: (await this.daysOff(q, [on]))[on] ?? null, sections: await this.repo.summary(q, on, this.ownOnly(ctx)) }
    })
  }

  staffDay(ctx: SchoolCtx, date: string | null) {
    return this.db.tx(ctx, async (q) => {
      const today = await this.repo.today(q)
      const on = date ?? today
      return { date: on, today, off: (await this.daysOff(q, [on]))[on] ?? null, staff: await this.repo.staffDay(q, on) }
    })
  }
  saveStaffDay(ctx: SchoolCtx, date: string, marks: StaffMark[]) {
    return this.db.tx(ctx, async (q) => {
      if (date > (await this.repo.today(q))) throw new AppError(409, 'TOO_EARLY', 'This day has not come yet.')
      const old = await this.repo.staffDay(q, date)
      const names = new Map(old.map((s) => [s.id, s.name]))
      if (marks.some((m) => !names.has(m.staffId)) || new Set(marks.map((m) => m.staffId)).size < marks.length) throw new AppError(409, 'LIST_CHANGED', 'The staff list has changed. Refresh the page.')
      await this.repo.saveStaff(q, ctx.schoolId, date, marks)
      const away = (list: { name: string; status: string | null }[]) => list.filter((s) => s.status && s.status !== 'present').map((s) => `${s.name} ${s.status}`)
      await audit(q, ctx, old.some((s) => s.status) ? 'corrected' : 'took', 'staff attendance', date,
        old.some((s) => s.status) ? { notPresent: away(old as any) } : null, { date, notPresent: away(marks.map((m) => ({ name: names.get(m.staffId)!, status: m.status }))) })
    })
  }
}
