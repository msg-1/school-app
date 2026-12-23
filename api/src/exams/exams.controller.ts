import { Body, Controller, Delete, Get, HttpCode, Param, Post, Put, Query } from '@nestjs/common'
import { z } from 'zod'
import { type SchoolCtx, Who } from '../common/context.js'
import { Needs } from '../common/guard.js'
import { id, optionalText, text, Valid } from '../common/validate.js'
import { ExamsService } from './exams.service.js'

const max = z.int('Enter whole marks.').min(0, 'Enter 0 or more.').max(1000, 'Enter 1,000 or less.')
const Maxima = z.object({ theoryMax: max, internalMax: max })
const some = { message: 'Theory and internal cannot both be 0.', path: ['theoryMax'] }
const Exam = z.object({ name: text('a name', 60), weight: z.int('Enter a whole percentage.').min(0, 'Enter 0 to 100.').max(100, 'Enter 0 to 100.') })
const batchIds = z.array(id).min(1, 'Choose at least one section.').max(200)
const New = Exam.extend({ ...Maxima.shape, batchIds }).refine((m) => m.theoryMax + m.internalMax > 0, some)
const Sections = Maxima.extend({ batchIds }).refine((m) => m.theoryMax + m.internalMax > 0, some)
const Paper = Maxima.refine((m) => m.theoryMax + m.internalMax > 0, some)
const mark = z.number('Enter the marks.').min(0, 'Marks cannot be below 0.').max(1000).multipleOf(0.5, 'Use whole or half marks.')
/** Only what this person changed. Students in neither list keep the marks they have, which someone else may have entered meanwhile. */
const Marks = z.object({ clear: z.array(id).max(500).default([]), marks: z.array(z.object({ studentId: id, status: z.enum(['present', 'absent', 'excused']), theory: mark, internal: mark })).max(500) })
const Which = z.object({ batch: id, exam: id.optional() })
const Report = z.object({ batchId: id, examId: id.nullish().transform((v) => v ?? null) })
const Remark = Report.extend({ studentId: id, remark: optionalText(300) })
const Withdraw = Report.extend({ reason: text('a reason', 200), /** One student's card only. */ studentId: id.nullish().transform((v) => v ?? null) })

@Controller('exams')
export class ExamsController {
  constructor(private service: ExamsService) {}
  @Get() @Needs('exams', 'own')
  list(@Who() ctx: SchoolCtx) {
    return this.service.list(ctx)
  }
  @Post() @Needs('exams', 'edit')
  add(@Who() ctx: SchoolCtx, @Body(new Valid(New)) b: z.infer<typeof New>) {
    return this.service.add(ctx, b)
  }
  @Get(':id') @Needs('exams', 'own')
  get(@Who() ctx: SchoolCtx, @Param('id') examId: string) {
    return this.service.get(ctx, examId)
  }
  @Put(':id') @HttpCode(204) @Needs('exams', 'edit')
  async update(@Who() ctx: SchoolCtx, @Param('id') examId: string, @Body(new Valid(Exam)) b: z.infer<typeof Exam>) {
    await this.service.update(ctx, examId, b)
  }
  @Delete(':id') @HttpCode(204) @Needs('exams', 'edit')
  async remove(@Who() ctx: SchoolCtx, @Param('id') examId: string) {
    await this.service.remove(ctx, examId)
  }
  @Post(':id/sections') @Needs('exams', 'edit')
  sections(@Who() ctx: SchoolCtx, @Param('id') examId: string, @Body(new Valid(Sections)) b: z.infer<typeof Sections>) {
    return this.service.addSections(ctx, examId, b.batchIds, b.theoryMax, b.internalMax)
  }
  @Get('papers/:id') @Needs('exams', 'own')
  marks(@Who() ctx: SchoolCtx, @Param('id') paperId: string) {
    return this.service.marks(ctx, paperId)
  }
  @Put('papers/:id') @HttpCode(204) @Needs('exams', 'edit')
  async paper(@Who() ctx: SchoolCtx, @Param('id') paperId: string, @Body(new Valid(Paper)) b: z.infer<typeof Paper>) {
    await this.service.updatePaper(ctx, paperId, b.theoryMax, b.internalMax)
  }
  @Delete('papers/:id') @HttpCode(204) @Needs('exams', 'edit')
  async removePaper(@Who() ctx: SchoolCtx, @Param('id') paperId: string) {
    await this.service.removePaper(ctx, paperId)
  }
  @Put('papers/:id/marks') @HttpCode(204) @Needs('exams', 'own')
  async saveMarks(@Who() ctx: SchoolCtx, @Param('id') paperId: string, @Body(new Valid(Marks)) b: z.infer<typeof Marks>) {
    await this.service.saveMarks(ctx, paperId, b.marks, b.clear)
  }
}

@Controller('reports')
export class ReportsController {
  constructor(private service: ExamsService) {}
  /** One section's cards for an exam, or for the whole year when no exam is named. */
  @Get() @Needs('exams', 'own')
  report(@Who() ctx: SchoolCtx, @Query(new Valid(Which)) w: z.infer<typeof Which>) {
    return this.service.report(ctx, w.batch, w.exam ?? null)
  }
  @Get('students/:id') @Needs('exams', 'own')
  student(@Who() ctx: SchoolCtx, @Param('id') studentId: string) {
    return this.service.student(ctx, studentId)
  }
  @Put('remark') @HttpCode(204) @Needs('exams', 'own')
  async remark(@Who() ctx: SchoolCtx, @Body(new Valid(Remark)) b: z.infer<typeof Remark>) {
    await this.service.setRemark(ctx, b.batchId, b.examId, b.studentId, b.remark)
  }
  @Post('publish') @Needs('exams', 'edit')
  publish(@Who() ctx: SchoolCtx, @Body(new Valid(Report)) b: z.infer<typeof Report>) {
    return this.service.publish(ctx, b.batchId, b.examId)
  }
  @Post('withdraw') @HttpCode(204) @Needs('exams', 'edit')
  async withdraw(@Who() ctx: SchoolCtx, @Body(new Valid(Withdraw)) b: z.infer<typeof Withdraw>) {
    await this.service.withdraw(ctx, b.batchId, b.examId, b.reason, b.studentId)
  }
}
