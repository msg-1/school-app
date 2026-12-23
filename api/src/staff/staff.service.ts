import { Injectable } from '@nestjs/common'
import { audit } from '../audit/audit.service.js'
import { AuthRepository } from '../auth/auth.repository.js'
import type { SchoolCtx } from '../common/context.js'
import { Db, type Row, type Tx } from '../common/db.js'
import { AppError, notFound } from '../common/errors.js'
import { hashPassword, temporaryPassword } from '../common/passwords.js'
import type { Role } from '../common/permissions.js'
import { PasswordRequests } from '../platform/requests.js'
import { StaffRepository } from './staff.repository.js'

export type StaffInput = {
  firstName: string; lastName: string; qualification: string
  phone: string | null; email: string | null; roles: Role[]; isActive: boolean; handOver: boolean
}
const view = (s: Row) => ({ name: `${s.first_name} ${s.last_name}`.trim(), qualification: s.qualification, phone: s.phone, email: s.email, roles: s.roles, active: s.is_active })

@Injectable()
export class StaffService {
  constructor(private db: Db, private repo: StaffRepository, private auth: AuthRepository, private requests: PasswordRequests) {}

  list(ctx: SchoolCtx) {
    return this.db.tx(ctx, (q) => this.repo.list(q))
  }

  /** Returns a temporary password to hand over, or null when the person already has a login from another school. */
  async create(ctx: SchoolCtx, b: StaffInput) {
    if (b.roles.includes('admin')) this.mustBeAdmin(ctx)
    const password = temporaryPassword()
    const hash = await hashPassword(password)
    return this.db.tx(ctx, async (q) => {
      await this.repo.lock(q)
      if (b.roles.includes('admin')) await this.takeOver(q, ctx, null, b)
      const { userId, isNew } = await this.findOrAddUser(q, b, hash)
      const id = await this.repo.add(q, ctx.schoolId, userId, b)
      await this.repo.setRoles(q, ctx.schoolId, id, b.roles)
      await audit(q, ctx, 'added', 'staff', id, null, view((await this.repo.find(q, id))!))
      return { id, temporaryPassword: isNew ? password : null }
    })
  }

  /** Also used when a new school's head is added. */
  async findOrAddUser(q: Tx, b: { phone: string | null; email: string | null }, hash: string) {
    const found = await this.repo.findUser(q, b.phone, b.email)
    if (found.some((u) => u.is_platform_owner)) throw new AppError(409, 'OWN_LOGIN', 'This login belongs to the platform owner. Use another phone or email.')
    if (found.length > 1) throw new AppError(409, 'DUPLICATE', 'This phone and email belong to two different people.')
    const u = found[0]
    if (!u) return { userId: await this.repo.addUser(q, b.phone, b.email, hash), isNew: true }
    if ((b.phone && b.phone !== u.phone) || (b.email && b.email !== u.email))
      throw new AppError(409, 'DUPLICATE', 'This phone or email belongs to a login with different details. Enter only the one they log in with.')
    // Nobody uses this login now. Phone numbers get new owners, so whoever had it before must not get in with their old password.
    if (!(await this.auth.allSchools(q, u.id)).length) {
      await this.auth.setPassword(q, u.id, hash, true)
      return { userId: u.id, isNew: true }
    }
    return { userId: u.id, isNew: false }
  }

  update(ctx: SchoolCtx, id: string, b: StaffInput) {
    return this.db.tx(ctx, async (q) => {
      await this.repo.lock(q)
      const old = await this.repo.find(q, id)
      if (!old) throw notFound('staff member')
      if (old.roles.includes('admin') || b.roles.includes('admin') || ((old.has_full || old.has_more) && id !== ctx.staffId)) this.mustBeAdmin(ctx)
      if (ctx.standsIn && id === ctx.staffId && [...b.roles].sort().join() !== [...old.roles].sort().join())
        throw new AppError(403, 'OWN_ROLES', 'You have the head’s access for a time. Only the head can change your own roles.')
      const [was, will] = [old.is_active && old.roles.includes('admin'), b.isActive && b.roles.includes('admin')]
      if (was && !will && !(await this.repo.heads(q, id)).length)
        throw new AppError(409, 'LAST_ADMIN', 'A school always needs a head. Make another person the head first.')
      if (will && !was) await this.takeOver(q, ctx, id, b)
      const stopsTeaching = !b.isActive || !b.roles.includes('teacher')
      const teaching = stopsTeaching ? await this.repo.teaching(q, id) : []
      if (teaching.length)
        throw new AppError(409, 'STILL_TEACHING', `Assign another teacher to ${teaching.map((t) => t.name).join(', ')} first.`)
      const buses = await this.repo.buses(q, id, b.isActive ? b.roles : [])
      if (buses.length) throw new AppError(409, 'STILL_ON_BUS', `Give ${buses.map((x) => x.name).join(', ')} another driver or attendant first.`)
      if (b.phone !== old.phone || b.email !== old.email) {
        await this.mustOwnLogin(q, ctx, old.user_id, 'change their phone or email')
        await this.repo.setContact(q, old.user_id, b.phone, b.email)
      }
      await this.repo.update(q, id, b)
      await this.repo.setRoles(q, ctx.schoolId, id, b.roles)
      // Access given for a time must not come back with them, or stay when they are no longer the head.
      if ((!b.isActive || (will && !was)) && (await this.repo.endAccess(q, id))) await audit(q, ctx, 'stopped', 'access of one person', id, { name: view(old).name }, null)
      await audit(q, ctx, 'changed', 'staff', id, view(old), view((await this.repo.find(q, id))!))
    })
  }

  async resetPassword(ctx: SchoolCtx, id: string) {
    const password = temporaryPassword()
    const hash = await hashPassword(password)
    await this.db.tx(ctx, async (q) => {
      await this.repo.lock(q)
      const s = await this.repo.find(q, id)
      if (!s) throw notFound('staff member')
      if (s.roles.includes('admin') || s.has_full || s.has_more) this.mustBeAdmin(ctx)
      if (await this.repo.isShared(q, s.user_id, ctx.schoolId)) await this.requests.use(q, ctx, s.user_id)
      else await this.requests.close(q, s.user_id, ctx.schoolId)
      await this.auth.setPassword(q, s.user_id, hash, true)
      await audit(q, ctx, 'password reset', 'staff', id, null, { name: view(s).name })
    })
    return { temporaryPassword: password }
  }

  /** For someone whose login is also used at another school. */
  askReset(ctx: SchoolCtx, id: string) {
    return this.db.tx(ctx, async (q) => {
      const s = await this.repo.find(q, id)
      if (!s) throw notFound('staff member')
      if (s.roles.includes('admin') || s.has_full || s.has_more) this.mustBeAdmin(ctx)
      await this.requests.ask(q, ctx, s.user_id, view(s).name)
    })
  }

  /** A school has one head. A new one takes the role from the person who has it now, who keeps their other roles. */
  private async takeOver(q: Tx, ctx: SchoolCtx, id: string | null, b: StaffInput) {
    for (const h of await this.repo.heads(q, id)) {
      const name = view(h).name
      if (!b.handOver) throw new AppError(409, 'HEAD_TAKEN', `${name} is the head. A school has one head.`)
      const roles = h.roles.filter((r: string) => r !== 'admin')
      if (!roles.length) throw new AppError(409, 'NEEDS_ROLE', `Give ${name} another role too, such as Teacher. Then try again.`)
      await this.repo.setRoles(q, ctx.schoolId, h.id, roles)
      await audit(q, ctx, 'changed', 'staff', h.id, view(h), { ...view(h), roles })
    }
  }

  /** Stops someone with staff access from making themselves, or a friend, the head, and from using the login of whoever has the head's access. */
  private mustBeAdmin(ctx: SchoolCtx) {
    if (!ctx.roles.includes('admin') || ctx.standsIn) throw new AppError(403, 'NOT_ALLOWED', 'Only the head can do this.')
  }

  /** Stops one school from taking over a login that another school also uses. */
  private async mustOwnLogin(q: Tx, ctx: SchoolCtx, userId: string, action: string) {
    if (await this.repo.isShared(q, userId, ctx.schoolId))
      throw new AppError(409, 'SHARED_LOGIN', `This person also uses their login outside your school, so you cannot ${action}. They can change it themselves.`)
  }
}
