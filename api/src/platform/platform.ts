import { randomUUID } from 'node:crypto'
import { Body, Controller, Get, Injectable, Param, Post } from '@nestjs/common'
import { z } from 'zod'
import { AcademicsRepository } from '../academics/academics.repository.js'
import { yearDates } from '../academics/academics.service.js'
import { audit } from '../audit/audit.service.js'
import { AuthRepository } from '../auth/auth.repository.js'
import { type Ctx, Who } from '../common/context.js'
import { Db, type Tx } from '../common/db.js'
import { notFound } from '../common/errors.js'
import { PlatformOwner } from '../common/guard.js'
import { hashPassword, temporaryPassword } from '../common/passwords.js'
import { contact, contactMessage, email, optionalText, phone, text, Valid } from '../common/validate.js'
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

@Injectable()
export class PlatformRepository {
  schools(q: Tx) {
    return q.rows('select id, name, pack, created_at from schools order by name')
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
