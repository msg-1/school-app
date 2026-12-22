import { Body, Controller, Delete, Get, HttpCode, Param, Post, Put } from '@nestjs/common'
import { z } from 'zod'
import { type SchoolCtx, Who } from '../common/context.js'
import { notFound } from '../common/errors.js'
import { Needs } from '../common/guard.js'
import { id, optionalText, text, Valid } from '../common/validate.js'
import type { Part } from './academics.repository.js'
import { AcademicsService } from './academics.service.js'

const optionalId = id.nullish().transform((v) => v ?? null)
const School = z.object({
  name: text('the school name'),
  registrationNo: optionalText(60),
  phone: optionalText(20),
  email: optionalText(120),
  address: optionalText(300),
})
const Year = z.object({ startYear: z.int().min(2000).max(2100) })
const Named = z.object({ name: text('a name', 80) })
const Class = z.object({ name: text('a name', 80), otherNames: optionalText(120) })
const Templates = z.object({ keys: z.array(z.string()).min(1, 'Choose at least one.').max(20) })
const Subject = z.object({ name: text('a name', 80), elective: z.boolean().optional() })
const Change = Subject.extend({ otherNames: z.string().trim().max(120, 'Use 120 letters or fewer.').optional() })
const Batch = z.object({ name: text('a section name', 40), standardId: id, yearId: id, classTeacherId: optionalId })
const BatchChange = z.object({ name: text('a section name', 40), classTeacherId: optionalId })
const Teacher = z.object({ teacherId: optionalId })

const PARTS: Record<string, Part> = { courses: 'courses', classes: 'standards', subjects: 'subjects' }
const partOf = (name: string): Part => {
  if (!Object.hasOwn(PARTS, name)) throw notFound('page')
  return PARTS[name]!
}

@Controller()
export class AcademicsController {
  constructor(private service: AcademicsService) {}

  @Get('school') @Needs('school', 'view')
  school(@Who() ctx: SchoolCtx) {
    return this.service.school(ctx)
  }
  @Put('school') @HttpCode(204) @Needs('school', 'edit')
  async updateSchool(@Who() ctx: SchoolCtx, @Body(new Valid(School)) b: z.infer<typeof School>) {
    await this.service.updateSchool(ctx, b)
  }

  @Get('years') @Needs('batches', 'own')
  years(@Who() ctx: SchoolCtx) {
    return this.service.years(ctx)
  }
  @Post('years') @Needs('school', 'edit')
  addYear(@Who() ctx: SchoolCtx, @Body(new Valid(Year)) b: z.infer<typeof Year>) {
    return this.service.addYear(ctx, b.startYear)
  }
  @Post('years/:id/start') @HttpCode(204) @Needs('school', 'edit')
  async startYear(@Who() ctx: SchoolCtx, @Param('id') yearId: string) {
    await this.service.makeCurrent(ctx, yearId)
  }

  @Get('structure') @Needs('school', 'view')
  structure(@Who() ctx: SchoolCtx) {
    return this.service.structure(ctx)
  }
  @Post('structure/templates') @HttpCode(204) @Needs('school', 'edit')
  async templates(@Who() ctx: SchoolCtx, @Body(new Valid(Templates)) b: z.infer<typeof Templates>) {
    await this.service.addTemplates(ctx, b.keys)
  }
  @Post('structure/courses') @Needs('school', 'edit')
  addCourse(@Who() ctx: SchoolCtx, @Body(new Valid(Named)) b: z.infer<typeof Named>) {
    return this.service.addCourse(ctx, b.name)
  }
  @Post('structure/courses/:id/classes') @Needs('school', 'edit')
  addClass(@Who() ctx: SchoolCtx, @Param('id') courseId: string, @Body(new Valid(Class)) b: z.infer<typeof Class>) {
    return this.service.addStandard(ctx, courseId, b.name, b.otherNames)
  }
  @Post('structure/classes/:id/subjects') @Needs('school', 'edit')
  addSubject(@Who() ctx: SchoolCtx, @Param('id') classId: string, @Body(new Valid(Subject)) b: z.infer<typeof Subject>) {
    return this.service.addSubject(ctx, classId, b.name, b.elective ?? false)
  }
  @Put('structure/:part/:id') @HttpCode(204) @Needs('school', 'edit')
  async changePart(@Who() ctx: SchoolCtx, @Param('part') part: string, @Param('id') partId: string, @Body(new Valid(Change)) b: z.infer<typeof Change>) {
    await this.service.changePart(ctx, partOf(part), partId, b.name, b.elective, b.otherNames)
  }
  @Delete('structure/:part/:id') @HttpCode(204) @Needs('school', 'edit')
  async removePart(@Who() ctx: SchoolCtx, @Param('part') part: string, @Param('id') partId: string) {
    await this.service.removePart(ctx, partOf(part), partId)
  }

  @Get('batches') @Needs('batches', 'own')
  batches(@Who() ctx: SchoolCtx) {
    return this.service.batches(ctx)
  }
  @Get('batches/teachers') @Needs('batches', 'edit')
  teachers(@Who() ctx: SchoolCtx) {
    return this.service.teachers(ctx)
  }
  @Get('batches/classes') @Needs('batches', 'edit')
  async classes(@Who() ctx: SchoolCtx) {
    return (await this.service.structure(ctx)).courses
  }
  @Get('batches/:id') @Needs('batches', 'own')
  batch(@Who() ctx: SchoolCtx, @Param('id') batchId: string) {
    return this.service.batch(ctx, batchId)
  }
  @Post('batches') @Needs('batches', 'edit')
  addBatch(@Who() ctx: SchoolCtx, @Body(new Valid(Batch)) b: z.infer<typeof Batch>) {
    return this.service.addBatch(ctx, b)
  }
  @Put('batches/:id') @HttpCode(204) @Needs('batches', 'edit')
  async updateBatch(@Who() ctx: SchoolCtx, @Param('id') batchId: string, @Body(new Valid(BatchChange)) b: z.infer<typeof BatchChange>) {
    await this.service.updateBatch(ctx, batchId, b.name, b.classTeacherId)
  }
  @Delete('batches/:id') @HttpCode(204) @Needs('batches', 'edit')
  async removeBatch(@Who() ctx: SchoolCtx, @Param('id') batchId: string) {
    await this.service.removeBatch(ctx, batchId)
  }
  @Put('batches/:id/subjects/:subjectId') @HttpCode(204) @Needs('batches', 'edit')
  async setTeacher(@Who() ctx: SchoolCtx, @Param('id') batchId: string, @Param('subjectId') subjectId: string, @Body(new Valid(Teacher)) b: z.infer<typeof Teacher>) {
    await this.service.setSubjectTeacher(ctx, batchId, subjectId, b.teacherId)
  }
}
