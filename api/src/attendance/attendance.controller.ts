import { Body, Controller, Get, HttpCode, Param, Put, Query } from '@nestjs/common'
import { z } from 'zod'
import { type SchoolCtx, Who } from '../common/context.js'
import { Needs } from '../common/guard.js'
import { date, id, optionalText, Valid } from '../common/validate.js'
import { AttendanceService } from './attendance.service.js'

const Month = z.object({ month: z.string().regex(/^20\d\d-(0[1-9]|1[0-2])$/, 'Choose a month.') })
const Session = z.object({ date, number: z.coerce.number().int().min(1).max(4).default(1) })
const Take = Session.extend({ absent: z.array(id).max(500), /** Everyone the teacher saw on the list. */ listed: z.array(id).max(500).optional() })
const Day = z.object({ date: date.optional() })
const StaffDay = z.object({
  date,
  marks: z.array(z.object({ staffId: id, status: z.enum(['present', 'half', 'absent', 'leave']), remarks: optionalText(120) })).min(1).max(2000),
})

@Controller()
export class AttendanceController {
  constructor(private service: AttendanceService) {}

  @Get('attendance/sections') @Needs('attendance', 'own')
  sections(@Who() ctx: SchoolCtx) {
    return this.service.sections(ctx)
  }
  @Get('attendance/summary') @Needs('attendance', 'own')
  summary(@Who() ctx: SchoolCtx, @Query(new Valid(Day)) d: z.infer<typeof Day>) {
    return this.service.summary(ctx, d.date ?? null)
  }
  @Get('attendance/:batchId') @Needs('attendance', 'own')
  register(@Who() ctx: SchoolCtx, @Param('batchId') batchId: string, @Query(new Valid(Month)) m: z.infer<typeof Month>) {
    return this.service.register(ctx, batchId, m.month)
  }
  @Get('attendance/:batchId/roll-call') @Needs('attendance', 'own')
  rollCall(@Who() ctx: SchoolCtx, @Param('batchId') batchId: string, @Query(new Valid(Session)) s: z.infer<typeof Session>) {
    return this.service.rollCall(ctx, batchId, s.date, s.number)
  }
  @Put('attendance/:batchId/roll-call') @HttpCode(204) @Needs('attendance', 'own')
  async take(@Who() ctx: SchoolCtx, @Param('batchId') batchId: string, @Body(new Valid(Take)) b: z.infer<typeof Take>) {
    await this.service.take(ctx, batchId, b.date, b.number, b.absent, b.listed)
  }

  @Get('staff-attendance') @Needs('staff_attendance', 'view')
  staffDay(@Who() ctx: SchoolCtx, @Query(new Valid(Day)) d: z.infer<typeof Day>) {
    return this.service.staffDay(ctx, d.date ?? null)
  }
  @Put('staff-attendance') @HttpCode(204) @Needs('staff_attendance', 'edit')
  async saveStaffDay(@Who() ctx: SchoolCtx, @Body(new Valid(StaffDay)) b: z.infer<typeof StaffDay>) {
    await this.service.saveStaffDay(ctx, b.date, b.marks)
  }
}
