import { Injectable } from '@nestjs/common'
import { audit } from '../audit/audit.service.js'
import type { Ctx } from '../common/context.js'
import { Db } from '../common/db.js'
import { AppError } from '../common/errors.js'
import { checkPassword, hashPassword } from '../common/passwords.js'
import { hashToken, newToken } from '../common/session.js'
import { loginName } from '../common/validate.js'
import { SettingsService } from '../settings/settings.service.js'
import { AuthRepository } from './auth.repository.js'

@Injectable()
export class AuthService {
  constructor(private db: Db, private repo: AuthRepository, private settings: SettingsService) {}

  /** Returns the session token to put in the cookie. */
  async login(typed: string, password: string) {
    const identifier = loginName(typed)
    // shortcut: slows guesses per login name only, add a per-address limit at the proxy before public launch.
    const locked = await this.db.tx(null, (q) => this.repo.countAttempt(q, identifier))
    if (locked) throw new AppError(429, 'TOO_MANY_TRIES', 'Too many wrong passwords. Wait a few minutes, then try again.')
    const user = await this.db.tx(null, (q) => this.repo.findLogin(q, identifier))
    if (!(await checkPassword(user?.password_hash, password)) || !user)
      throw new AppError(401, 'WRONG_LOGIN', 'The login name or password is wrong.')
    const token = newToken()
    await this.db.tx(null, async (q) => {
      // A reset that finished while the password was being checked wins.
      if (!(await this.repo.stillUses(q, user.id, user.password_hash))) throw new AppError(401, 'WRONG_LOGIN', 'The login name or password is wrong.')
      // After the login is held, in the same order as a reset, so that the two never wait for each other.
      await this.repo.clearAttempts(q, identifier)
      const schools = await this.repo.schools(q, user.id)
      // With several schools, the person picks one after logging in.
      await this.repo.createSession(q, hashToken(token), user.id, schools.length === 1 ? schools[0]!.id : null)
    })
    return token
  }

  logout(ctx: Ctx) {
    return this.db.tx(null, (q) => this.repo.endSession(q, ctx.tokenHash))
  }

  async changePassword(ctx: Ctx, current: string, next: string) {
    const stored = await this.db.tx(null, (q) => this.repo.passwordHash(q, ctx.userId))
    if (!(await checkPassword(stored?.password_hash, current)))
      throw new AppError(400, 'WRONG_PASSWORD', 'Your current password is wrong.', { current: 'This is not your current password.' })
    if (current === next)
      throw new AppError(400, 'SAME_PASSWORD', 'Choose a password you are not using now.', { next: 'Choose a different password.' })
    const hash = await hashPassword(next)
    await this.db.tx(null, async (q) => {
      if (!(await this.repo.stillUses(q, ctx.userId, stored!.password_hash))) throw new AppError(409, 'PASSWORD_RESET', 'Your password was reset just now. Log in with the new one.')
      await this.repo.setPassword(q, ctx.userId, hash, false, ctx.tokenHash)
    })
  }

  async chooseSchool(ctx: Ctx, schoolId: string) {
    await this.db.tx(null, async (q) => {
      const mine = await this.repo.schools(q, ctx.userId)
      if (!mine.some((s) => s.id === schoolId)) throw new AppError(403, 'NOT_ALLOWED', 'You do not work at this school.')
      await this.repo.useSchool(q, ctx.tokenHash, schoolId)
    })
  }

  tourSeen(ctx: Ctx) {
    return this.db.tx(ctx, async (q) => {
      // Only the first time counts, so opening the tour again changes nothing.
      if ((await this.repo.setTourSeen(q, ctx.userId)) && ctx.schoolId) await audit(q, { ...ctx, schoolId: ctx.schoolId }, 'saw', 'tour', ctx.userId, null, null)
    })
  }

  /** Everything the screens need to draw the right menu. The server still checks each request. */
  async me(ctx: Ctx) {
    const waiting = ctx.isPlatformOwner ? await this.db.tx({ schoolId: null, isPlatformOwner: true }, (q) => this.repo.waiting(q)) : null
    return this.db.tx(ctx, async (q) => {
      const p = await this.repo.person(q, ctx.userId)
      const school = ctx.schoolId ? await this.repo.schoolName(q) : null
      const children = ctx.guardianId || ctx.studentId ? await this.repo.children(q, ctx.guardianId, ctx.studentId) : []
      return {
        name: p?.first_name ? `${p.first_name} ${p.last_name}`.trim() : ctx.studentId ? children[0]!.name : ctx.guardianId ? 'Parent' : (p?.email ?? p?.phone),
        mustChangePassword: ctx.mustChangePassword,
        tourSeen: p?.tour_seen ?? true,
        isPlatformOwner: ctx.isPlatformOwner,
        waiting,
        staffId: ctx.staffId,
        roles: ctx.roles,
        standsIn: ctx.standsIn ? { until: await this.repo.standsUntil(q, ctx.staffId!) } : null,
        isStudent: !!ctx.studentId,
        access: ctx.access,
        owns: ctx.owns,
        school: ctx.schoolId ? { id: ctx.schoolId, ...school, ...(await this.settings.look(q)) } : null,
        children,
        paused: ctx.schoolId ? null : await this.repo.paused(q, ctx.userId),
        unread: await this.repo.unread(q, ctx.userId, ctx.modules),
        schools: await this.repo.schools(q, ctx.userId),
      }
    })
  }
}
