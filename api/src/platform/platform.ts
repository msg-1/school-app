import { randomUUID } from 'node:crypto'
import { Body, Controller, Get, HttpCode, Injectable, Param, Post, Put } from '@nestjs/common'
import { z } from 'zod'
import { AcademicsRepository } from '../academics/academics.repository.js'
import { yearDates } from '../academics/academics.service.js'
import { audit } from '../audit/audit.service.js'
import { AuthRepository } from '../auth/auth.repository.js'
import { type Ctx, Who } from '../common/context.js'
import { Db, enter, type Row, type Tx } from '../common/db.js'
import { AppError, notFound } from '../common/errors.js'
import { PlatformOwner } from '../common/guard.js'
import { hashPassword, temporaryPassword } from '../common/passwords.js'
import { contact, contactMessage, email, id, loginName, optionalText, phone, text, Valid } from '../common/validate.js'
import { type Pack, PACKS, SETTINGS } from '../settings/registry.js'
import { SettingsRepository } from '../settings/settings.repository.js'
import { SettingsService } from '../settings/settings.service.js'
import { StaffRepository } from '../staff/staff.repository.js'
import { StaffService } from '../staff/staff.service.js'
import { LoginsRepository, PasswordRequests } from './requests.js'

const features = SETTINGS.modules.check
const Features = z.object({ features })
const School = z
  .object({
    name: text('the school name'),
    pack: z.enum(Object.keys(PACKS) as [Pack, ...Pack[]], { error: 'Choose a starting pack.' }),
    /** Left out, the school gets the parts of its pack. */
    features: features.optional(),
    firstName: text("the head’s first name", 60),
    lastName: optionalText(60),
    phone: phone.nullish().transform((v) => v ?? null),
    email: email.nullish().transform((v) => v ?? null),
  })
  .refine(contact, contactMessage)
type SchoolInput = z.infer<typeof School>
const Find = z.object({ login: text('a phone, email or student login') })
const Reset = z.object({ userId: id })
/** Why a school is paused. Its head sees the first one. */
const PAUSE = { payment: 'Payment not received', asked: 'The school asked for it', other: 'Another reason' }
const Power = z.object({ isOn: z.boolean(), reason: z.enum(Object.keys(PAUSE) as [keyof typeof PAUSE], { error: 'Choose a reason.' }).optional() }).refine((b) => b.isOn || b.reason, { error: 'Choose a reason.', path: ['reason'] })

@Injectable()
export class PlatformRepository {
  schools(q: Tx) {
    return q.rows('select id, name, pack, is_on, pause_reason, created_at from schools order by name')
  }
  /** Everything about the school the transaction is in, for the platform owner's list. */
  async details(q: Tx) {
    return q.one(
      `select s.id, s.name, s.pack, s.is_on, s.pause_reason, s.paused_at, upper(s.code) as code, s.registration_no, s.phone, s.email, s.address, s.created_at,
         (select count(*)::int from students where exited_on is null) as students, (select count(*)::int from staff where is_active) as staff,
         (select count(*)::int from batches b join academic_years y on y.id = b.year_id and y.status = 'current') as sections,
         (select count(distinct g.id)::int from guardians g join guardian_students l on l.guardian_id = g.id join students c on c.id = l.student_id and c.exited_on is null) as parents,
         (select max(created_at) from audit_log) as last_change
       from schools s where s.id = current_school()`)
  }
  /** Without a reason it is active. */
  setPause(q: Tx, id: string, reason: string | null) {
    return q.rows('update schools set is_on = $2::text is null, pause_reason = $2, paused_at = case when $2::text is not null then coalesce(paused_at, now()) end where id = $1', [id, reason])
  }
  addSchool(q: Tx, id: string, name: string, pack: string, features: string[]) {
    return q.rows('insert into schools (id, name, pack, features) values ($1, $2, $3, $4)', [id, name, pack, features])
  }
}

/** The platform owner adds schools, and can open one to see and change what its head can. The school's audit log shows that they did. */
@Injectable()
export class PlatformService {
  constructor(
    private db: Db,
    private repo: PlatformRepository,
    private academics: AcademicsRepository,
    private settings: SettingsRepository,
    private rules: SettingsService,
    private staff: StaffRepository,
    private staffService: StaffService,
    private auth: AuthRepository,
    private logins: LoginsRepository,
    private requests: PasswordRequests,
  ) {}

  schools(ctx: Ctx) {
    return this.db.tx({ schoolId: null, isPlatformOwner: ctx.isPlatformOwner }, (q) => this.repo.schools(q))
  }

  async addSchool(ctx: Ctx, b: SchoolInput) {
    const schoolId = randomUUID()
    const inSchool = { ...ctx, schoolId }
    const password = temporaryPassword()
    const hash = await hashPassword(password)
    const start = { ...PACKS[b.pack], modules: b.features ?? PACKS[b.pack].modules }
    return this.db.tx(inSchool, async (q) => {
      await this.repo.addSchool(q, schoolId, b.name, b.pack, start.modules)
      for (const [key, value] of Object.entries(start)) await this.settings.add(q, inSchool, key, value, null)
      const now = new Date(Date.now() + 5.5 * 3_600_000)
      const first = SETTINGS.yearStart.start
      const startYear = now.getUTCMonth() + 1 >= first ? now.getUTCFullYear() : now.getUTCFullYear() - 1
      const y = yearDates(startYear, first, SETTINGS.yearEnd.start)
      await this.academics.addYear(q, schoolId, y.name, y.from, y.to, 'current')
      const { userId, isNew } = await this.staffService.findOrAddUser(q, b, hash)
      const staffId = await this.staff.add(q, schoolId, userId, { ...b, qualification: '' })
      await this.staff.setRoles(q, schoolId, staffId, ['admin'])
      await audit(q, inSchool, 'added', 'school', schoolId, null, { name: b.name, pack: b.pack, features: start.modules })
      return { id: schoolId, temporaryPassword: isNew ? password : null }
    })
  }

  async school(ctx: Ctx, id: string) {
    return this.inside(ctx, id, async (q, s) => ({
      ...s, ...(await this.rules.features(q)), heads: (await this.staff.heads(q, null)).map((h) => ({ name: `${h.first_name} ${h.last_name}`.trim(), phone: h.phone, email: h.email, hasLoggedIn: !h.must_change_password })),
    }))
  }
  /** From now on this session works in that school, with the access of its head. */
  async open(ctx: Ctx, id: string) {
    await this.inside(ctx, id, async (q, s) => {
      await this.auth.useSchool(q, ctx.tokenHash, id)
      await audit(q, { ...ctx, schoolId: id }, 'opened', 'school', id, null, { name: s.name })
    })
  }
  async leave(ctx: Ctx) {
    await this.db.tx(null, (q) => this.auth.useSchool(q, ctx.tokenHash, null))
  }
  async setOn(ctx: Ctx, id: string, b: z.infer<typeof Power>) {
    const reason = b.isOn ? null : b.reason!
    await this.inside(ctx, id, async (q, s) => {
      if (s.pause_reason === reason) return
      await this.repo.setPause(q, id, reason)
      await audit(q, { ...ctx, schoolId: id }, reason ? 'paused' : 'started again', 'school', id, null, { name: s.name, ...(reason && { reason: PAUSE[reason] }) })
    })
  }
  async setFeatures(ctx: Ctx, id: string, list: string[]) {
    await this.inside(ctx, id, (q) => this.rules.give(q, { ...ctx, schoolId: id }, list))
  }
  private inside<T>(ctx: Ctx, id: string, work: (q: Tx, school: Row) => Promise<T>) {
    return this.db.tx({ ...ctx, schoolId: id }, async (q) => {
      const s = await this.repo.details(q)
      if (!s) throw notFound('school')
      return work(q, s)
    })
  }

  /** Finds one login by its exact phone, email or name. There is no list to look through. */
  findLogin(ctx: Ctx, typed: string) {
    return this.db.tx({ schoolId: null, isPlatformOwner: ctx.isPlatformOwner }, async (q) => {
      const u = await this.logins.find(q, { name: loginName(typed) })
      if (!u) throw new AppError(404, 'NOT_FOUND', 'Nobody logs in with this. Check it and try again.', { login: 'Nobody logs in with this.' })
      if (u.is_platform_owner) throw new AppError(409, 'OWN_LOGIN', 'This is a platform owner’s login. It cannot be reset here.')
      const schools = []
      for (const s of await this.auth.schools(q, u.id)) {
        await enter(q, s.id)
        schools.push({ name: s.name, ...(await this.logins.usedAs(q, u.id)) })
      }
      return { userId: u.id, login: u.login, schools }
    })
  }
  /** For someone no school can help, such as a parent with children in two schools. Every school they belong to sees it in its audit log. */
  async resetLogin(ctx: Ctx, userId: string) {
    const password = temporaryPassword()
    const hash = await hashPassword(password)
    return this.db.tx({ schoolId: null, isPlatformOwner: ctx.isPlatformOwner }, async (q) => {
      const u = await this.logins.find(q, { id: userId })
      const schools = u && !u.is_platform_owner ? await this.auth.allSchools(q, u.id) : []
      if (!u || !schools.length) throw new AppError(409, 'NOT_IN_USE', 'No school uses this login now, so it cannot be reset.')
      await this.auth.setPassword(q, u.id, hash, true)
      for (const s of schools) {
        await enter(q, s.id)
        await audit(q, { ...ctx, schoolId: s.id }, 'password reset', 'login', u.id, null, { login: u.login })
      }
      await this.requests.close(q, u.id, null)
      return { login: u.login, temporaryPassword: password }
    })
  }

  /** For a head who forgot their password, since nobody in the school can reset it. The school sees this in its audit log. */
  async resetHead(ctx: Ctx, schoolId: string) {
    const password = temporaryPassword()
    const hash = await hashPassword(password)
    const inSchool = { ...ctx, schoolId }
    return this.db.tx(inSchool, async (q) => {
      const [head] = await this.staff.heads(q, null)
      if (!head) throw notFound('school')
      await this.auth.setPassword(q, head.user_id, hash, true)
      await this.requests.close(q, head.user_id, null)
      for (const s of await this.auth.allSchools(q, head.user_id)) if (s.id !== schoolId) {
        await enter(q, s.id)
        await audit(q, { ...ctx, schoolId: s.id }, 'password reset', 'login', head.user_id, null, { login: head.phone ?? head.email })
      }
      await enter(q, schoolId)
      await audit(q, inSchool, 'password reset', 'staff', head.id, null, { name: `${head.first_name} ${head.last_name}`.trim() })
      return { name: `${head.first_name} ${head.last_name}`.trim(), phone: head.phone, email: head.email, temporaryPassword: password }
    })
  }
}

@Controller('platform/schools')
export class PlatformController {
  constructor(private service: PlatformService) {}
  @Get() @PlatformOwner()
  schools(@Who() ctx: Ctx) {
    return this.service.schools(ctx)
  }
  @Post() @PlatformOwner()
  add(@Who() ctx: Ctx, @Body(new Valid(School)) b: SchoolInput) {
    return this.service.addSchool(ctx, b)
  }
  @Get(':id') @PlatformOwner()
  school(@Who() ctx: Ctx, @Param('id') schoolId: string) {
    return this.service.school(ctx, schoolId)
  }
  @Post('leave') @HttpCode(204) @PlatformOwner()
  async leave(@Who() ctx: Ctx) {
    await this.service.leave(ctx)
  }
  @Post(':id/open') @HttpCode(204) @PlatformOwner()
  async open(@Who() ctx: Ctx, @Param('id') schoolId: string) {
    await this.service.open(ctx, schoolId)
  }
  @Put(':id') @HttpCode(204) @PlatformOwner()
  async setOn(@Who() ctx: Ctx, @Param('id') schoolId: string, @Body(new Valid(Power)) b: z.infer<typeof Power>) {
    await this.service.setOn(ctx, schoolId, b)
  }
  @Put(':id/features') @HttpCode(204) @PlatformOwner()
  async setFeatures(@Who() ctx: Ctx, @Param('id') schoolId: string, @Body(new Valid(Features)) b: z.infer<typeof Features>) {
    await this.service.setFeatures(ctx, schoolId, b.features)
  }
  @Post(':id/reset-head') @PlatformOwner()
  resetHead(@Who() ctx: Ctx, @Param('id') schoolId: string) {
    return this.service.resetHead(ctx, schoolId)
  }
}

/** Looking someone up is a POST, so that no phone number stands in an address or a log. */
@Controller('platform/logins')
export class PlatformLoginsController {
  constructor(private service: PlatformService) {}
  @Post('find') @HttpCode(200) @PlatformOwner()
  find(@Who() ctx: Ctx, @Body(new Valid(Find)) b: z.infer<typeof Find>) {
    return this.service.findLogin(ctx, b.login)
  }
  @Post('reset') @PlatformOwner()
  reset(@Who() ctx: Ctx, @Body(new Valid(Reset)) b: z.infer<typeof Reset>) {
    return this.service.resetLogin(ctx, b.userId)
  }
}
