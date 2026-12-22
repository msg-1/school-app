import { randomUUID } from 'node:crypto'
import { Body, Controller, Get, HttpCode, Injectable, Param, Post } from '@nestjs/common'
import { z } from 'zod'
import { AcademicsRepository } from '../academics/academics.repository.js'
import { yearDates } from '../academics/academics.service.js'
import { audit } from '../audit/audit.service.js'
import { AuthRepository } from '../auth/auth.repository.js'
import { type Ctx, Who } from '../common/context.js'
import { Db, type Tx } from '../common/db.js'
import { AppError, notFound } from '../common/errors.js'
import { PlatformOwner } from '../common/guard.js'
import { hashPassword, temporaryPassword } from '../common/passwords.js'
import { contact, contactMessage, email, id, loginName, optionalText, phone, text, Valid } from '../common/validate.js'
import { type Pack, PACKS, SETTINGS } from '../settings/registry.js'
import { SettingsRepository } from '../settings/settings.repository.js'
import { StaffRepository } from '../staff/staff.repository.js'
import { StaffService } from '../staff/staff.service.js'

const School = z
  .object({
    name: text('the school name'),
    pack: z.enum(Object.keys(PACKS) as [Pack, ...Pack[]], { error: 'Choose a starting pack.' }),
    firstName: text("the head’s first name", 60),
    lastName: optionalText(60),
    phone: phone.nullish().transform((v) => v ?? null),
    email: email.nullish().transform((v) => v ?? null),
  })
  .refine(contact, contactMessage)
type SchoolInput = z.infer<typeof School>
const Find = z.object({ login: text('a phone, email or student login') })
const Reset = z.object({ userId: id })

@Injectable()
export class PlatformRepository {
  schools(q: Tx) {
    return q.rows('select id, name, pack, created_at from schools order by name')
  }
  login(q: Tx, by: { name: string } | { id: string }) {
    return q.one<{ id: string; login: string; is_platform_owner: boolean }>(
      `select id, coalesce(phone, email, upper(username)) as login, is_platform_owner from users where ${'id' in by ? 'id = $1' : 'phone = $1 or email = $1 or username = $1'}`, ['id' in by ? by.id : by.name])
  }
  /** The rest of this transaction works in the given school. */
  enter(q: Tx, schoolId: string) {
    return q.rows(`select set_config('app.school_id', $1, true)`, [schoolId])
  }
  /** What someone is in the school the transaction is in, and no names, so that no school's records are shown. */
  async usedAs(q: Tx, userId: string) {
    return (await q.one<{ roles: string[]; parent: boolean; student: boolean }>(
      `select coalesce((select array_agg(r.role order by r.role) from staff s join staff_roles r on r.staff_id = s.id where s.user_id = $1 and s.is_active), '{}') as roles,
         exists (select 1 from guardians g join guardian_students l on l.guardian_id = g.id join students c on c.id = l.student_id where g.user_id = $1 and c.exited_on is null) as parent,
         exists (select 1 from students c where c.user_id = $1 and c.login_on and c.exited_on is null) as student`, [userId]))!
  }
  addSchool(q: Tx, id: string, name: string, pack: string) {
    return q.rows('insert into schools (id, name, pack) values ($1, $2, $3)', [id, name, pack])
  }
}

/** The platform owner adds schools. They cannot open a school's records: their session has no school. */
@Injectable()
export class PlatformService {
  constructor(
    private db: Db,
    private repo: PlatformRepository,
    private academics: AcademicsRepository,
    private settings: SettingsRepository,
    private staff: StaffRepository,
    private staffService: StaffService,
    private auth: AuthRepository,
  ) {}

  schools(ctx: Ctx) {
    return this.db.tx({ schoolId: null, isPlatformOwner: ctx.isPlatformOwner }, (q) => this.repo.schools(q))
  }

  async addSchool(ctx: Ctx, b: SchoolInput) {
    const schoolId = randomUUID()
    const inSchool = { ...ctx, schoolId }
    const password = temporaryPassword()
    const hash = await hashPassword(password)
    return this.db.tx(inSchool, async (q) => {
      await this.repo.addSchool(q, schoolId, b.name, b.pack)
      for (const [key, value] of Object.entries(PACKS[b.pack])) await this.settings.add(q, inSchool, key, value, null)
      const now = new Date(Date.now() + 5.5 * 3_600_000)
      const first = SETTINGS.yearStart.start
      const startYear = now.getUTCMonth() + 1 >= first ? now.getUTCFullYear() : now.getUTCFullYear() - 1
      const y = yearDates(startYear, first, SETTINGS.yearEnd.start)
      await this.academics.addYear(q, schoolId, y.name, y.from, y.to, 'current')
      const { userId, isNew } = await this.staffService.findOrAddUser(q, b, hash)
      const staffId = await this.staff.add(q, schoolId, userId, { ...b, qualification: '' })
      await this.staff.setRoles(q, schoolId, staffId, ['admin'])
      await audit(q, inSchool, 'added', 'school', schoolId, null, { name: b.name, pack: b.pack })
      return { id: schoolId, temporaryPassword: isNew ? password : null }
    })
  }

  /** Finds one login by its exact phone, email or name. There is no list to look through. */
  findLogin(ctx: Ctx, typed: string) {
    return this.db.tx({ schoolId: null, isPlatformOwner: ctx.isPlatformOwner }, async (q) => {
      const u = await this.repo.login(q, { name: loginName(typed) })
      if (!u) throw new AppError(404, 'NOT_FOUND', 'Nobody logs in with this. Check it and try again.', { login: 'Nobody logs in with this.' })
      if (u.is_platform_owner) throw new AppError(409, 'OWN_LOGIN', 'This is a platform owner’s login. It cannot be reset here.')
      const schools = []
      for (const s of await this.auth.schools(q, u.id)) {
        await this.repo.enter(q, s.id)
        schools.push({ name: s.name, ...(await this.repo.usedAs(q, u.id)) })
      }
      return { userId: u.id, login: u.login, schools }
    })
  }
  /** For someone no school can help, such as a parent with children in two schools. Every school they belong to sees it in its audit log. */
  async resetLogin(ctx: Ctx, userId: string) {
    const password = temporaryPassword()
    const hash = await hashPassword(password)
    return this.db.tx({ schoolId: null, isPlatformOwner: ctx.isPlatformOwner }, async (q) => {
      const u = await this.repo.login(q, { id: userId })
      const schools = u && !u.is_platform_owner ? await this.auth.schools(q, u.id) : []
      if (!u || !schools.length) throw new AppError(409, 'NOT_IN_USE', 'No school uses this login now, so it cannot be reset.')
      await this.auth.setPassword(q, u.id, hash, true)
      for (const s of schools) {
        await this.repo.enter(q, s.id)
        await audit(q, { ...ctx, schoolId: s.id }, 'password reset', 'login', u.id, null, { login: u.login })
      }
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
