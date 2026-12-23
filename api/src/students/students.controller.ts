import { Body, Controller, Delete, Get, Header, HttpCode, Param, Post, Put, Query } from '@nestjs/common'
import { z } from 'zod'
import { type SchoolCtx, Who } from '../common/context.js'
import { Needs, Public } from '../common/guard.js'
import { date, email, id, optionalText, phone, text, Valid } from '../common/validate.js'
import { StudentsService } from './students.service.js'

/** Excel puts in spaces that look alike but are not. One plain space is kept, so that the login made from it can be typed. */
const number = text('an admission number', 30).transform((v) => v.replace(/\s+/g, ' '))
const optionalPhone = phone.nullish().transform((v) => v ?? null)
const basics = {
  firstName: text('a first name', 60),
  lastName: optionalText(60),
  admissionNo: number,
}
const Student = z.object({
  ...basics,
  phone: optionalPhone.refine((v) => v !== null, 'Enter a 10-digit mobile number.'),
  email: email.nullish().transform((v) => v ?? ''),
  address: optionalText(300),
  joinedOn: date,
  details: z.record(z.string(), z.string()).default({}),
})
const Admit = Student.extend({ batchId: id.nullish().transform((v) => v ?? null), studentLogin: z.boolean().default(false) })
// The phone may be added later, so a class can be admitted from a name list.
const Change = Student.extend({ phone: optionalPhone })
const Past = Change.extend({ exitedOn: date, tcNo: optionalText(40), exitReason: optionalText(200) })
const Bulk = z.object({
  batchId: id,
  joinedOn: date,
  studentLogin: z.boolean().default(false),
  rows: z.array(z.object({ ...basics, phone: optionalPhone })).min(1, 'Add at least one student.').max(100, 'Admit up to 100 students at a time.'),
})
const Logins = z.object({ batchId: id })
const Section = z.object({ batchId: id, from: date })
const Exit = z.object({ on: date, tcNo: text('the TC number', 40), reason: text('a reason', 200) })
const Review = z.object({ accept: z.boolean() })
const Electives = z.object({ choices: z.array(z.object({ studentId: id, subjectIds: z.array(id).max(30) })).min(1).max(300) })
const Values = z.object({ values: z.record(z.string(), z.string()) })
const Find = z.object({
  find: z.string().trim().max(60).default(''),
  batch: id.optional(),
  state: z.enum(['active', 'past', 'review']).default('active'),
  page: z.coerce.number().int().min(1).max(10_000).default(1),
  sort: z.enum(['az', 'za', 'class', 'number', 'recent']).default('az'),
})

@Controller('students')
export class StudentsController {
  constructor(private service: StudentsService) {}

  @Get() @Needs('students', 'own')
  list(@Who() ctx: SchoolCtx, @Query(new Valid(Find)) f: z.infer<typeof Find>) {
    return this.service.list(ctx, { find: f.find, batchId: f.batch ?? null, state: f.state, page: f.page, sort: f.sort })
  }
  @Get('form') @Needs('students', 'own')
  form(@Who() ctx: SchoolCtx) {
    return this.service.getForm(ctx)
  }
  @Get('export') @Needs('students', 'own') @Header('Content-Type', 'text/csv; charset=utf-8') @Header('Content-Disposition', 'attachment; filename="students.csv"')
  export(@Who() ctx: SchoolCtx) {
    return this.service.exportCsv(ctx)
  }
  @Get('electives/:batchId') @Needs('students', 'own')
  electives(@Who() ctx: SchoolCtx, @Param('batchId') batchId: string) {
    return this.service.electives(ctx, batchId)
  }
  @Put('electives/:batchId') @HttpCode(204) @Needs('students', 'own')
  async setElectives(@Who() ctx: SchoolCtx, @Param('batchId') batchId: string, @Body(new Valid(Electives)) b: z.infer<typeof Electives>) {
    await this.service.setElectives(ctx, batchId, b.choices)
  }
  @Get(':id') @Needs('students', 'own')
  get(@Who() ctx: SchoolCtx, @Param('id') studentId: string) {
    return this.service.get(ctx, studentId)
  }
  @Post() @Needs('students', 'own')
  admit(@Who() ctx: SchoolCtx, @Body(new Valid(Admit)) { batchId, studentLogin, ...b }: z.infer<typeof Admit>) {
    return this.service.admit(ctx, b, batchId, studentLogin)
  }
  @Post('bulk') @Needs('students', 'own')
  bulk(@Who() ctx: SchoolCtx, @Body(new Valid(Bulk)) b: z.infer<typeof Bulk>) {
    return this.service.bulkAdmit(ctx, b.batchId, b.joinedOn, b.rows, b.studentLogin)
  }
  @Post('past') @Needs('students', 'edit')
  past(@Who() ctx: SchoolCtx, @Body(new Valid(Past)) b: z.infer<typeof Past>) {
    return this.service.addPast(ctx, b)
  }
  @Put(':id') @Needs('students', 'edit')
  update(@Who() ctx: SchoolCtx, @Param('id') studentId: string, @Body(new Valid(Change)) b: z.infer<typeof Change>) {
    return this.service.update(ctx, studentId, b)
  }
  @Post(':id/section') @HttpCode(204) @Needs('students', 'edit')
  async section(@Who() ctx: SchoolCtx, @Param('id') studentId: string, @Body(new Valid(Section)) b: z.infer<typeof Section>) {
    await this.service.changeSection(ctx, studentId, b.batchId, b.from)
  }
  @Post(':id/exit') @HttpCode(204) @Needs('students', 'edit')
  async exit(@Who() ctx: SchoolCtx, @Param('id') studentId: string, @Body(new Valid(Exit)) b: z.infer<typeof Exit>) {
    await this.service.exit(ctx, studentId, b.on, b.tcNo, b.reason)
  }
  @Put(':id/exit') @HttpCode(204) @Needs('students', 'edit')
  async changeExit(@Who() ctx: SchoolCtx, @Param('id') studentId: string, @Body(new Valid(Exit)) b: z.infer<typeof Exit>) {
    await this.service.changeExit(ctx, studentId, b.on, b.tcNo, b.reason)
  }
  @Post(':id/return') @Needs('students', 'edit')
  bringBack(@Who() ctx: SchoolCtx, @Param('id') studentId: string) {
    return this.service.bringBack(ctx, studentId)
  }
  @Post(':id/reset-password') @Needs('students', 'edit')
  reset(@Who() ctx: SchoolCtx, @Param('id') studentId: string) {
    return this.service.resetParentPassword(ctx, studentId)
  }
  @Post(':id/ask-reset') @HttpCode(204) @Needs('students', 'edit')
  async askReset(@Who() ctx: SchoolCtx, @Param('id') studentId: string) {
    await this.service.askReset(ctx, studentId)
  }
  @Post('logins') @Needs('students', 'own')
  logins(@Who() ctx: SchoolCtx, @Body(new Valid(Logins)) b: z.infer<typeof Logins>) {
    return this.service.makeLogins(ctx, b.batchId)
  }
  @Post(':id/login') @Needs('students', 'own')
  login(@Who() ctx: SchoolCtx, @Param('id') studentId: string) {
    return this.service.resetLogin(ctx, studentId)
  }
  @Delete(':id/login') @HttpCode(204) @Needs('students', 'own')
  async stopLogin(@Who() ctx: SchoolCtx, @Param('id') studentId: string) {
    await this.service.stopLogin(ctx, studentId)
  }
  @Post(':id/link') @Needs('students', 'edit')
  link(@Who() ctx: SchoolCtx, @Param('id') studentId: string) {
    return this.service.createLink(ctx, studentId)
  }
  @Post(':id/review') @HttpCode(204) @Needs('students', 'edit')
  async review(@Who() ctx: SchoolCtx, @Param('id') studentId: string, @Body(new Valid(Review)) b: z.infer<typeof Review>) {
    await this.service.review(ctx, studentId, b.accept)
  }
}

/** For parents who open a link or QR code. The token in the link is the only key. */
@Controller('update-link')
export class UpdateLinkController {
  constructor(private service: StudentsService) {}
  @Get(':token') @Public()
  open(@Param('token') token: string) {
    return this.service.openLink(token)
  }
  @Post(':token') @HttpCode(204) @Public()
  async submit(@Param('token') token: string, @Body(new Valid(Values)) b: z.infer<typeof Values>) {
    await this.service.submitByLink(token, b.values)
  }
}
