import { Body, Controller, Get, HttpCode, Injectable, Param, Post, Query, Res } from '@nestjs/common'
import type { Response } from 'express'
import { z } from 'zod'
import { AttendanceRepository } from '../attendance/attendance.repository.js'
import { AttendanceService, dayMark, monthDays, nice } from '../attendance/attendance.service.js'
import { type FamilyCtx, Who } from '../common/context.js'
import { Db, type Row, type Tx } from '../common/db.js'
import { AppError, notFound } from '../common/errors.js'
import { ParentOnly, ParentOrStudent } from '../common/guard.js'
import { date, text, Valid } from '../common/validate.js'
import { DiaryRepository, Message } from '../diary/diary.js'
import { sendFile } from '../diary/files.js'
import { notify, unnotify } from '../diary/notifications.js'
import { FeesRepository } from '../fees/fees.repository.js'
import { FeesService } from '../fees/fees.service.js'
import { ExamsService } from '../exams/exams.service.js'
import { HolidaysRepository } from '../holidays/holidays.js'
import { Answers, TestsService } from '../learning/tests.js'
import { SettingsService } from '../settings/settings.service.js'
import { TripsService } from '../transport/trips.js'
import { StudentsRepository } from '../students/students.repository.js'
import { PRIVATE, StudentsService } from '../students/students.service.js'
import { TimetableRepository, TimetableService } from '../timetable/timetable.js'

const Month = z.object({ month: z.string().regex(/^20\d\d-(0[1-9]|1[0-2])$/, 'Choose a month.') })
const Before = z.object({ before: z.string().regex(/^\d{1,18}$/).optional() })
const Leave = z.object({ from: date, to: date, reason: text('a reason', 200) }).refine((l) => l.to >= l.from, { message: 'The last day cannot be before the first.', path: ['to'] })
const Values = z.object({ values: z.record(z.string(), z.string()) })

/** What a family sees. Every method first checks that the student is this parent's own child, or the student who is logged in. */
@Injectable()
export class ParentsService {
  constructor(
    private db: Db,
    private students: StudentsRepository,
    private studentsService: StudentsService,
    private attendance: AttendanceRepository,
    private attendanceService: AttendanceService,
    private timetable: TimetableRepository,
    private timetableService: TimetableService,
    private diary: DiaryRepository,
    private holidays: HolidaysRepository,
    private fees: FeesService,
    private feesRepo: FeesRepository,
    private testsService: TestsService,
    private exams: ExamsService,
    private trips: TripsService,
    private settings: SettingsService,
  ) {}

  private forChild<T>(ctx: FamilyCtx, id: string, module: string | null, work: (q: Tx, child: Row) => Promise<T>) {
    if (module && ctx.modules && !ctx.modules.includes(module)) throw new AppError(403, 'NOT_ALLOWED', 'Your school does not use this part of the app.')
    return this.db.tx(ctx, async (q) => {
      const mine = ctx.studentId === id || (!!ctx.guardianId && (await this.students.parentsOf(q, [id])).some((p) => p.user_id === ctx.userId))
      const child = mine && (await this.students.find(q, id))
      if (!child || child.exited_on) throw notFound('student')
      return work(q, child)
    })
  }

  month(ctx: FamilyCtx, id: string, month: string) {
    return this.forChild(ctx, id, 'attendance', async (q) => {
      const days = monthDays(month)
      return {
        today: await this.attendance.today(q), days, off: await this.attendanceService.daysOff(q, days),
        marks: Object.fromEntries((await this.attendance.studentMarks(q, id, days[0]!, days.at(-1)!)).map((m) => [m.date, dayMark(m)])),
        // Why a parent asked for leave stays between them and the school.
        leave: ctx.studentId ? [] : await this.attendance.leaveNotices(q, id),
      }
    })
  }
  sendLeave(ctx: FamilyCtx, id: string, l: z.infer<typeof Leave>) {
    return this.forChild(ctx, id, 'attendance', async (q, child) => {
      if (l.from < (await this.attendance.today(q))) throw new AppError(400, 'INVALID_INPUT', 'Choose today or a later day.', { from: 'This day is over.' })
      if (Date.parse(l.to) - Date.parse(l.from) > 60 * 86_400_000) throw new AppError(400, 'INVALID_INPUT', 'For more than 60 days, speak to the school.', { to: 'This is more than 60 days.' })
      // Both parents may send it, each from their own phone.
      if ((await this.attendance.leaveNotices(q, id)).some((x) => x.from_date === l.from && x.to_date === l.to)) throw new AppError(409, 'ALREADY_SENT', 'Leave for these days was already sent.')
      const row = await this.attendance.addLeave(q, ctx.schoolId, id, l, ctx.userId)
      const when = l.from === l.to ? nice(l.from) : `${nice(l.from)} to ${nice(l.to)}`
      await notify(q, ctx.schoolId, await this.diary.officeFor(q, id, 'attendance'), 'leave', row!.id, `${child.name} is on leave: ${when}. ${l.reason}`, child.batch_id ? `/attendance?batch=${child.batch_id}` : '/attendance')
      return row
    })
  }
  cancelLeave(ctx: FamilyCtx, id: string, leaveId: string) {
    return this.forChild(ctx, id, 'attendance', async (q, child) => {
      const l = (await this.attendance.cancelLeave(q, id, leaveId)) as Row | undefined
      if (!l) throw notFound('leave notice')
      await unnotify(q, 'leave', [leaveId])
      // Attendance may be taken already, with the child away.
      const when = l.from_date === l.to_date ? nice(l.from_date) : `${nice(l.from_date)} to ${nice(l.to_date)}`
      await notify(q, ctx.schoolId, await this.diary.officeFor(q, id, 'attendance'), 'leave', `${leaveId}/cancelled/${id}`, `${child.name} comes to school after all. The leave for ${when} was cancelled.`, child.batch_id ? `/attendance?batch=${child.batch_id}` : '/attendance')
    })
  }

  week(ctx: FamilyCtx, id: string) {
    return this.forChild(ctx, id, 'timetable', async (q, child) => ({
      ...(await this.timetableService.week(q)), section: child.section, slots: child.batch_id ? await this.timetable.slots(q, { batchId: child.batch_id }) : [],
    }))
  }
  messages(ctx: FamilyCtx, id: string, before: string | null) {
    return this.forChild(ctx, id, 'diary', (q) => this.diary.studentThread(q, id, before, !!ctx.studentId))
  }
  file(ctx: FamilyCtx, id: string, fileId: string) {
    return this.forChild(ctx, id, 'diary', (q) => this.diary.studentFile(q, id, fileId, !!ctx.studentId))
  }
  reply(ctx: FamilyCtx, id: string, body: string) {
    return this.forChild(ctx, id, 'diary', async (q, child) => {
      if (ctx.studentId && (await this.settings.values(q)).studentsWrite !== 'yes') throw new AppError(403, 'NOT_ALLOWED', 'Your school does not take messages from students here. Speak to your teacher.')
      const messageId = await this.diary.add(q, ctx.schoolId, { studentId: id, body, forStudent: !!ctx.studentId }, ctx.userId, ctx.studentId ? 'student' : 'parent')
      await notify(q, ctx.schoolId, await this.diary.officeFor(q, id, 'diary'), 'diary', messageId, `${child.name}${ctx.studentId ? '' : '’s parent'}: ${body}`, `/diary?student=${id}`)
      // Parents know what their child writes.
      if (ctx.studentId) await notify(q, ctx.schoolId, (await this.students.parentsOf(q, [id])).map((p) => p.user_id), 'diary', messageId, `${child.name} wrote to the school: ${body}`, `/my/diary?child=${id}`)
      return { id: messageId }
    })
  }
  studentLogin(ctx: FamilyCtx, id: string) {
    return this.forChild(ctx, id, null, async (q) => {
      const u = await this.students.loginOf(q, id)
      return { login: u?.login_on ? { name: u.username.toUpperCase(), hasLoggedIn: !u.must_change_password } : null }
    })
  }
  async resetStudentLogin(ctx: FamilyCtx, id: string) {
    const [ready] = await this.studentsService.passwords(1)
    return this.forChild(ctx, id, null, (q, child) => this.studentsService.resetByParent(ctx, q, child, ready!))
  }
  details(ctx: FamilyCtx, id: string) {
    return this.forChild(ctx, id, null, async (q, child) => {
      const form = await this.studentsService.form(q, true)
      const pending = await this.students.pending(q, id)
      return {
        name: child.name, section: child.section, admissionNo: child.admission_no, joinedOn: child.joined_on, phone: child.phone, email: child.email, address: child.address,
        known: form.filter((f) => child.details[f.key]).map((f) => ({ key: f.key, label: f.label, group: f.group, value: f.private ? 'Saved with the school' : child.details[f.key] })),
        missing: await this.studentsService.missing(q, child),
        // What was sent stays hidden like what is saved. The page only says that it waits.
        pending: pending ? Object.fromEntries(Object.entries(pending.changes).filter(([k]) => !PRIVATE.has(k))) : null,
        waiting: form.filter((f) => f.private && pending?.changes[f.key]).map((f) => f.label),
      }
    })
  }
  submitDetails(ctx: FamilyCtx, id: string, values: Record<string, string>) {
    return this.forChild(ctx, id, null, (q, child) => this.studentsService.submit(q, child, values, ctx.userId))
  }
  feeAccount(ctx: FamilyCtx, id: string) {
    return this.forChild(ctx, id, 'fees', async (q) => {
      const a = await this.fees.account(q, id)
      return { ...a, today: await this.attendance.today(q), reductions: a.reductions.filter((r) => !r.reversed_on).map(({ given_by: _, ...r }) => r) }
    })
  }
  receipt(ctx: FamilyCtx, id: string, paymentId: string) {
    return this.forChild(ctx, id, 'fees', async (q) => {
      const p = await this.feesRepo.payment(q, paymentId)
      if (p?.student_id !== id) throw notFound('receipt')
      return p
    })
  }
  tests(ctx: FamilyCtx, id: string) {
    return this.forChild(ctx, id, 'tests', (q) => this.testsService.childTests(q, id))
  }
  test(ctx: FamilyCtx, id: string, testId: string) {
    return this.forChild(ctx, id, 'tests', (q) => this.testsService.childTest(q, id, testId))
  }
  submitTest(ctx: FamilyCtx, id: string, testId: string, answers: (number | null)[]) {
    return this.forChild(ctx, id, 'tests', (q) => this.testsService.submit(q, ctx.schoolId, id, testId, answers, ctx.userId))
  }
  reports(ctx: FamilyCtx, id: string) {
    return this.forChild(ctx, id, 'exams', (q) => this.exams.published(q, id))
  }
  bus(ctx: FamilyCtx, id: string) {
    return this.forChild(ctx, id, 'transport', async (q) => ({ bus: await this.trips.forStudent(q, id, !ctx.studentId) }))
  }
  holidayList(ctx: FamilyCtx) {
    return this.db.tx(ctx, async (q) => (await this.holidays.list(q)).map(({ added_by: _, ...h }) => h))
  }
}

@Controller('my')
export class ParentsController {
  constructor(private service: ParentsService) {}
  @Get('holidays') @ParentOrStudent()
  holidays(@Who() ctx: FamilyCtx) {
    return this.service.holidayList(ctx)
  }
  @Get(':child/attendance') @ParentOrStudent()
  month(@Who() ctx: FamilyCtx, @Param('child') child: string, @Query(new Valid(Month)) m: z.infer<typeof Month>) {
    return this.service.month(ctx, child, m.month)
  }
  @Post(':child/leave') @ParentOnly()
  leave(@Who() ctx: FamilyCtx, @Param('child') child: string, @Body(new Valid(Leave)) l: z.infer<typeof Leave>) {
    return this.service.sendLeave(ctx, child, l)
  }
  @Post(':child/leave/:leaveId/cancel') @HttpCode(204) @ParentOnly()
  async cancel(@Who() ctx: FamilyCtx, @Param('child') child: string, @Param('leaveId') leaveId: string) {
    await this.service.cancelLeave(ctx, child, leaveId)
  }
  @Get(':child/timetable') @ParentOrStudent()
  week(@Who() ctx: FamilyCtx, @Param('child') child: string) {
    return this.service.week(ctx, child)
  }
  @Get(':child/diary') @ParentOrStudent()
  messages(@Who() ctx: FamilyCtx, @Param('child') child: string, @Query(new Valid(Before)) b: z.infer<typeof Before>) {
    return this.service.messages(ctx, child, b.before ?? null)
  }
  @Get(':child/diary/files/:file') @ParentOrStudent()
  async file(@Who() ctx: FamilyCtx, @Param('child') child: string, @Param('file') file: string, @Res() res: Response) {
    sendFile(res, await this.service.file(ctx, child, file))
  }
  @Post(':child/diary') @ParentOrStudent()
  reply(@Who() ctx: FamilyCtx, @Param('child') child: string, @Body(new Valid(Message)) m: z.infer<typeof Message>) {
    return this.service.reply(ctx, child, m.body)
  }
  @Get(':child/fees') @ParentOnly()
  fees(@Who() ctx: FamilyCtx, @Param('child') child: string) {
    return this.service.feeAccount(ctx, child)
  }
  @Get(':child/receipts/:id') @ParentOnly()
  receipt(@Who() ctx: FamilyCtx, @Param('child') child: string, @Param('id') paymentId: string) {
    return this.service.receipt(ctx, child, paymentId)
  }
  @Get(':child/tests') @ParentOrStudent()
  tests(@Who() ctx: FamilyCtx, @Param('child') child: string) {
    return this.service.tests(ctx, child)
  }
  @Get(':child/tests/:id') @ParentOrStudent()
  test(@Who() ctx: FamilyCtx, @Param('child') child: string, @Param('id') testId: string) {
    return this.service.test(ctx, child, testId)
  }
  @Post(':child/tests/:id') @HttpCode(204) @ParentOrStudent()
  async submitTest(@Who() ctx: FamilyCtx, @Param('child') child: string, @Param('id') testId: string, @Body(new Valid(Answers)) b: z.infer<typeof Answers>) {
    await this.service.submitTest(ctx, child, testId, b.answers)
  }
  @Get(':child/reports') @ParentOrStudent()
  reports(@Who() ctx: FamilyCtx, @Param('child') child: string) {
    return this.service.reports(ctx, child)
  }
  @Get(':child/bus') @ParentOrStudent()
  bus(@Who() ctx: FamilyCtx, @Param('child') child: string) {
    return this.service.bus(ctx, child)
  }
  @Get(':child/login') @ParentOnly()
  login(@Who() ctx: FamilyCtx, @Param('child') child: string) {
    return this.service.studentLogin(ctx, child)
  }
  @Post(':child/login') @ParentOnly()
  resetLogin(@Who() ctx: FamilyCtx, @Param('child') child: string) {
    return this.service.resetStudentLogin(ctx, child)
  }
  @Get(':child/details') @ParentOnly()
  details(@Who() ctx: FamilyCtx, @Param('child') child: string) {
    return this.service.details(ctx, child)
  }
  @Post(':child/details') @HttpCode(204) @ParentOnly()
  async submit(@Who() ctx: FamilyCtx, @Param('child') child: string, @Body(new Valid(Values)) b: z.infer<typeof Values>) {
    await this.service.submitDetails(ctx, child, b.values)
  }
}
