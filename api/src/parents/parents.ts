import { Body, Controller, Get, HttpCode, Injectable, Param, Post, Query } from '@nestjs/common'
import { z } from 'zod'
import { AttendanceRepository } from '../attendance/attendance.repository.js'
import { AttendanceService, dayMark, monthDays, nice } from '../attendance/attendance.service.js'
import { type ParentCtx, Who } from '../common/context.js'
import { Db, type Row, type Tx } from '../common/db.js'
import { AppError, notFound } from '../common/errors.js'
import { ParentOnly } from '../common/guard.js'
import { date, text, Valid } from '../common/validate.js'
import { DiaryRepository, Message } from '../diary/diary.js'
import { notify, unnotify } from '../diary/notifications.js'
import { FeesRepository } from '../fees/fees.repository.js'
import { FeesService } from '../fees/fees.service.js'
import { ExamsService } from '../exams/exams.service.js'
import { HolidaysRepository } from '../holidays/holidays.js'
import { Answers, TestsService } from '../learning/tests.js'
import { TripsService } from '../transport/trips.js'
import { StudentsRepository } from '../students/students.repository.js'
import { StudentsService } from '../students/students.service.js'
import { TimetableRepository, TimetableService } from '../timetable/timetable.js'

const Month = z.object({ month: z.string().regex(/^20\d\d-(0[1-9]|1[0-2])$/, 'Choose a month.') })
const Before = z.object({ before: z.string().regex(/^\d{1,18}$/).optional() })
const Leave = z.object({ from: date, to: date, reason: text('a reason', 200) }).refine((l) => l.to >= l.from, { message: 'The last day cannot be before the first.', path: ['to'] })
const Values = z.object({ values: z.record(z.string(), z.string()) })

/** Every method first checks that the student is this parent's own child. */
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
  ) {}

  private forChild<T>(ctx: ParentCtx, id: string, module: string | null, work: (q: Tx, child: Row) => Promise<T>) {
    if (module && ctx.modules && !ctx.modules.includes(module)) throw new AppError(403, 'NOT_ALLOWED', 'Your school does not use this part of the app.')
    return this.db.tx(ctx, async (q) => {
      const mine = (await this.students.parentsOf(q, [id])).some((p) => p.user_id === ctx.userId)
      const child = mine && (await this.students.find(q, id))
      if (!child || child.exited_on) throw notFound('student')
      return work(q, child)
    })
  }

  month(ctx: ParentCtx, id: string, month: string) {
    return this.forChild(ctx, id, 'attendance', async (q) => {
      const days = monthDays(month)
      return {
        today: await this.attendance.today(q), days, off: await this.attendanceService.daysOff(q, days),
        marks: Object.fromEntries((await this.attendance.studentMarks(q, id, days[0]!, days.at(-1)!)).map((m) => [m.date, dayMark(m)])),
        leave: await this.attendance.leaveNotices(q, id),
      }
    })
  }
  sendLeave(ctx: ParentCtx, id: string, l: z.infer<typeof Leave>) {
    return this.forChild(ctx, id, 'attendance', async (q, child) => {
      if (l.from < (await this.attendance.today(q))) throw new AppError(400, 'INVALID_INPUT', 'Choose today or a later day.', { from: 'This day is over.' })
      if (Date.parse(l.to) - Date.parse(l.from) > 60 * 86_400_000) throw new AppError(400, 'INVALID_INPUT', 'For more than 60 days, speak to the school.', { to: 'This is more than 60 days.' })
      const row = await this.attendance.addLeave(q, ctx.schoolId, id, l, ctx.userId)
      const when = l.from === l.to ? nice(l.from) : `${nice(l.from)} to ${nice(l.to)}`
      await notify(q, ctx.schoolId, await this.diary.officeFor(q, id), 'leave', row!.id, `${child.name} is on leave: ${when}. ${l.reason}`, '/attendance')
      return row
    })
  }
  cancelLeave(ctx: ParentCtx, id: string, leaveId: string) {
    return this.forChild(ctx, id, 'attendance', async (q) => {
      if (!(await this.attendance.cancelLeave(q, id, leaveId))) throw notFound('leave notice')
      await unnotify(q, 'leave', [leaveId])
    })
  }

  week(ctx: ParentCtx, id: string) {
    return this.forChild(ctx, id, 'timetable', async (q, child) => ({
      ...(await this.timetableService.week(q)), section: child.section, slots: child.batch_id ? await this.timetable.slots(q, { batchId: child.batch_id }) : [],
    }))
  }
  messages(ctx: ParentCtx, id: string, before: string | null) {
    return this.forChild(ctx, id, 'diary', (q) => this.diary.studentThread(q, id, before))
  }
  reply(ctx: ParentCtx, id: string, body: string) {
    return this.forChild(ctx, id, 'diary', async (q, child) => {
      const messageId = await this.diary.add(q, ctx.schoolId, { studentId: id, body }, ctx.userId, true)
      await notify(q, ctx.schoolId, await this.diary.officeFor(q, id), 'diary', messageId, `${child.name}’s parent: ${body}`, `/diary?student=${id}`)
      return { id: messageId }
    })
  }
  details(ctx: ParentCtx, id: string) {
    return this.forChild(ctx, id, null, async (q, child) => {
      const form = await this.studentsService.form(q, true)
      const pending = await this.students.pending(q, id)
      return {
        name: child.name, section: child.section, admissionNo: child.admission_no, joinedOn: child.joined_on, phone: child.phone, email: child.email, address: child.address,
        known: form.filter((f) => child.details[f.key]).map((f) => ({ key: f.key, label: f.label, group: f.group, value: child.details[f.key] })),
        missing: await this.studentsService.missing(q, child), pending: pending?.changes ?? null,
      }
    })
  }
  submitDetails(ctx: ParentCtx, id: string, values: Record<string, string>) {
    return this.forChild(ctx, id, null, (q, child) => this.studentsService.submit(q, child, values, ctx.userId))
  }
  feeAccount(ctx: ParentCtx, id: string) {
    return this.forChild(ctx, id, 'fees', async (q) => {
      const a = await this.fees.account(q, id)
      return { ...a, today: await this.attendance.today(q), reductions: a.reductions.filter((r) => !r.reversed_on).map(({ given_by: _, ...r }) => r) }
    })
  }
  receipt(ctx: ParentCtx, id: string, paymentId: string) {
    return this.forChild(ctx, id, 'fees', async (q) => {
      const p = await this.feesRepo.payment(q, paymentId)
      if (p?.student_id !== id) throw notFound('receipt')
      return p
    })
  }
  tests(ctx: ParentCtx, id: string) {
    return this.forChild(ctx, id, 'tests', (q) => this.testsService.childTests(q, id))
  }
  test(ctx: ParentCtx, id: string, testId: string) {
    return this.forChild(ctx, id, 'tests', (q) => this.testsService.childTest(q, id, testId))
  }
  submitTest(ctx: ParentCtx, id: string, testId: string, answers: (number | null)[]) {
    return this.forChild(ctx, id, 'tests', (q) => this.testsService.submit(q, ctx.schoolId, id, testId, answers, ctx.userId))
  }
  reports(ctx: ParentCtx, id: string) {
    return this.forChild(ctx, id, 'exams', (q) => this.exams.published(q, id))
  }
  bus(ctx: ParentCtx, id: string) {
    return this.forChild(ctx, id, 'transport', async (q) => ({ bus: await this.trips.forStudent(q, id) }))
  }
  holidayList(ctx: ParentCtx) {
    return this.db.tx(ctx, async (q) => (await this.holidays.list(q)).map(({ added_by: _, ...h }) => h))
  }
}

@Controller('my')
export class ParentsController {
  constructor(private service: ParentsService) {}
  @Get('holidays') @ParentOnly()
  holidays(@Who() ctx: ParentCtx) {
    return this.service.holidayList(ctx)
  }
  @Get(':child/attendance') @ParentOnly()
  month(@Who() ctx: ParentCtx, @Param('child') child: string, @Query(new Valid(Month)) m: z.infer<typeof Month>) {
    return this.service.month(ctx, child, m.month)
  }
  @Post(':child/leave') @ParentOnly()
  leave(@Who() ctx: ParentCtx, @Param('child') child: string, @Body(new Valid(Leave)) l: z.infer<typeof Leave>) {
    return this.service.sendLeave(ctx, child, l)
  }
  @Post(':child/leave/:leaveId/cancel') @HttpCode(204) @ParentOnly()
  async cancel(@Who() ctx: ParentCtx, @Param('child') child: string, @Param('leaveId') leaveId: string) {
    await this.service.cancelLeave(ctx, child, leaveId)
  }
  @Get(':child/timetable') @ParentOnly()
  week(@Who() ctx: ParentCtx, @Param('child') child: string) {
    return this.service.week(ctx, child)
  }
  @Get(':child/diary') @ParentOnly()
  messages(@Who() ctx: ParentCtx, @Param('child') child: string, @Query(new Valid(Before)) b: z.infer<typeof Before>) {
    return this.service.messages(ctx, child, b.before ?? null)
  }
  @Post(':child/diary') @ParentOnly()
  reply(@Who() ctx: ParentCtx, @Param('child') child: string, @Body(new Valid(Message)) m: z.infer<typeof Message>) {
    return this.service.reply(ctx, child, m.body)
  }
  @Get(':child/fees') @ParentOnly()
  fees(@Who() ctx: ParentCtx, @Param('child') child: string) {
    return this.service.feeAccount(ctx, child)
  }
  @Get(':child/receipts/:id') @ParentOnly()
  receipt(@Who() ctx: ParentCtx, @Param('child') child: string, @Param('id') paymentId: string) {
    return this.service.receipt(ctx, child, paymentId)
  }
  @Get(':child/tests') @ParentOnly()
  tests(@Who() ctx: ParentCtx, @Param('child') child: string) {
    return this.service.tests(ctx, child)
  }
  @Get(':child/tests/:id') @ParentOnly()
  test(@Who() ctx: ParentCtx, @Param('child') child: string, @Param('id') testId: string) {
    return this.service.test(ctx, child, testId)
  }
  @Post(':child/tests/:id') @HttpCode(204) @ParentOnly()
  async submitTest(@Who() ctx: ParentCtx, @Param('child') child: string, @Param('id') testId: string, @Body(new Valid(Answers)) b: z.infer<typeof Answers>) {
    await this.service.submitTest(ctx, child, testId, b.answers)
  }
  @Get(':child/reports') @ParentOnly()
  reports(@Who() ctx: ParentCtx, @Param('child') child: string) {
    return this.service.reports(ctx, child)
  }
  @Get(':child/bus') @ParentOnly()
  bus(@Who() ctx: ParentCtx, @Param('child') child: string) {
    return this.service.bus(ctx, child)
  }
  @Get(':child/details') @ParentOnly()
  details(@Who() ctx: ParentCtx, @Param('child') child: string) {
    return this.service.details(ctx, child)
  }
  @Post(':child/details') @HttpCode(204) @ParentOnly()
  async submit(@Who() ctx: ParentCtx, @Param('child') child: string, @Body(new Valid(Values)) b: z.infer<typeof Values>) {
    await this.service.submitDetails(ctx, child, b.values)
  }
}
