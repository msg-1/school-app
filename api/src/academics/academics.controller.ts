import { Body, Controller, Delete, Get, HttpCode, Param, Post, Put } from '@nestjs/common'
import { z } from 'zod'
import { type SchoolCtx, Who } from '../common/context.js'
import { Needs } from '../common/guard.js'
import { id, optionalText, text, Valid } from '../common/validate.js'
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
/** The current year on the screen, so that an old page cannot add a second one. */
const After = z.object({ afterYearId: id })
const most = z.int().min(0).max(1000).nullable().default(null)
const Subject = z.object({
  id: optionalId, name: text('the subject', 80), elective: z.boolean().default(false), pass: z.int().min(0).max(100).nullable().default(null), passOn: z.enum(['total', 'both', 'theory']).default('total'),
  gradeOnly: z.boolean().default(false), partOf: optionalText(80), theoryMax: most, internalMax: most,
}).refine((s) => (s.theoryMax === null ? s.internalMax === null : s.internalMax !== null && s.theoryMax + s.internalMax > 0), { message: 'Enter both theory and internal marks, or neither.', path: ['theoryMax'] })
/** Kept with one comma and a space between names, since headings split on that. */
const otherNames = optionalText(120).transform((v) => v.split(/[,/]/).map((x) => x.trim()).filter(Boolean).join(', '))
const Named = z.object({ name: text('a name', 80), otherNames })
const passMark = z.int('Enter a whole number.').min(0).max(100, 'The highest is 100.')
const Own = Named.extend({ pass: passMark.nullable().default(null) })
const Class = Named.extend({
  subjects: z.array(Subject).max(40).default([]),
  removed: z.array(id).max(40).default([]),
})
const Boards = z.object({ add: z.array(z.string()).max(50).default([]), stop: z.array(id).max(50).default([]), resume: z.array(id).max(50).default([]), /** By the key of a new board, or the id of one that is there. */ pass: z.record(z.string().max(60), passMark).default({}) })
const Batch = z.object({ name: text('a section name', 40), standardId: id, yearId: id, classTeacherId: optionalId })
const BatchChange = z.object({ name: text('a section name', 40), classTeacherId: optionalId })
const Teacher = z.object({ teacherId: optionalId })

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
  @Post('years/prepare') @HttpCode(200) @Needs('batches', 'edit')
  prepareNext(@Who() ctx: SchoolCtx, @Body(new Valid(After)) b: z.infer<typeof After>) {
    return this.service.prepareNext(ctx, b.afterYearId)
  }
  @Post('years/:id/start') @HttpCode(204) @Needs('school', 'edit')
  async startYear(@Who() ctx: SchoolCtx, @Param('id') yearId: string) {
    await this.service.makeCurrent(ctx, yearId)
  }

  @Get('structure') @Needs('school', 'view')
  structure(@Who() ctx: SchoolCtx) {
    return this.service.structure(ctx)
  }
  @Put('structure/courses') @HttpCode(204) @Needs('school', 'edit')
  async boards(@Who() ctx: SchoolCtx, @Body(new Valid(Boards)) b: z.infer<typeof Boards>) {
    await this.service.setBoards(ctx, b)
  }
  @Post('structure/courses') @Needs('school', 'edit')
  addCourse(@Who() ctx: SchoolCtx, @Body(new Valid(Own)) b: z.infer<typeof Own>) {
    return this.service.addCourse(ctx, b.name, b.otherNames, b.pass)
  }
  @Put('structure/courses/:id') @HttpCode(204) @Needs('school', 'edit')
  async changeCourse(@Who() ctx: SchoolCtx, @Param('id') courseId: string, @Body(new Valid(Named)) b: z.infer<typeof Named>) {
    await this.service.changeCourse(ctx, courseId, b.name, b.otherNames)
  }
  @Delete('structure/courses/:id') @HttpCode(204) @Needs('school', 'edit')
  async removeCourse(@Who() ctx: SchoolCtx, @Param('id') courseId: string) {
    await this.service.removePart(ctx, 'courses', courseId)
  }
  @Post('structure/courses/:id/classes') @Needs('school', 'edit')
  addClass(@Who() ctx: SchoolCtx, @Param('id') courseId: string, @Body(new Valid(Class)) b: z.infer<typeof Class>) {
    return this.service.saveClass(ctx, courseId, null, b)
  }
  @Put('structure/classes/:id') @Needs('school', 'edit')
  changeClass(@Who() ctx: SchoolCtx, @Param('id') classId: string, @Body(new Valid(Class)) b: z.infer<typeof Class>) {
    return this.service.saveClass(ctx, null, classId, b)
  }
  @Delete('structure/classes/:id') @HttpCode(204) @Needs('school', 'edit')
  async removeClass(@Who() ctx: SchoolCtx, @Param('id') classId: string) {
    await this.service.removePart(ctx, 'standards', classId)
  }

  @Get('batches') @Needs('batches', 'own')
  batches(@Who() ctx: SchoolCtx) {
    return this.service.batches(ctx)
  }
  /** The sections someone may work with for students or exams, whatever they may see on the page Sections. */
  @Get('batches/for/students') @Needs('students', 'own')
  forStudents(@Who() ctx: SchoolCtx) {
    return this.service.batchesFor(ctx, 'students')
  }
  @Get('batches/for/exams') @Needs('exams', 'own')
  forExams(@Who() ctx: SchoolCtx) {
    return this.service.batchesFor(ctx, 'exams')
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
