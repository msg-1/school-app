import { Injectable } from '@nestjs/common'
import type { Request } from 'express'
import { audit } from '../audit/audit.service.js'
import type { Ctx } from '../common/context.js'
import { Db } from '../common/db.js'
import { AppError } from '../common/errors.js'
import { checkPassword, hashPassword } from '../common/passwords.js'
import { PerAddress } from '../common/limits.js'
import { newSecret, otpLink, stepOf } from '../common/totp.js'
import { hashToken, newToken } from '../common/session.js'
import { loginName } from '../common/validate.js'
import { SettingsService } from '../settings/settings.service.js'
import { AuthRepository } from './auth.repository.js'

@Injectable()
export class AuthService {
  constructor(private db: Db, private repo: AuthRepository, private settings: SettingsService) {}

  /** Wrong tries from one address, whatever names were tried. */
  private wrong = new PerAddress(60, 15)

  /** Returns the session token to put in the cookie. */
  async login(b: { identifier: string; password: string; code?: string }, req: Request) {
    this.wrong.check(req)
    const identifier = loginName(b.identifier)
    // Five from one address, so that a stranger elsewhere cannot lock someone out. Twenty from all addresses together.
    const keys = [[`${identifier}|${req.ip}`, 5], [identifier, 20]] as const
    for (const [key, free] of keys)
      if (await this.db.tx(null, (q) => this.repo.countAttempt(q, key, free))) throw new AppError(429, 'TOO_MANY_TRIES', 'Too many wrong passwords. Wait a few minutes, then try again.')
    const user = await this.db.tx(null, (q) => this.repo.findLogin(q, identifier))
    if (!(await checkPassword(user?.password_hash, b.password)) || !user) {
      this.wrong.count(req)
      throw new AppError(401, 'WRONG_LOGIN', 'The login name or password is wrong.')
    }
    if (user.is_old) throw new AppError(401, 'TEMPORARY_OLD', 'This temporary password is too old. Ask for a new one.')
    const step = user.totp_secret && b.code ? stepOf(user.totp_secret, b.code, user.totp_last) : null
    if (user.totp_secret && !step) {
      if (!b.code) throw new AppError(401, 'CODE_NEEDED', 'Enter the code from your authenticator app.')
      this.wrong.count(req)
      throw new AppError(401, 'WRONG_CODE', 'This code is wrong or was used. Wait for the next one.', { code: 'Wait for the next code, then try again.' })
    }
    const token = newToken()
    await this.db.tx(null, async (q) => {
      // A reset that finished while the password was being checked wins.
      if (!(await this.repo.stillUses(q, user.id, user.password_hash))) throw new AppError(401, 'WRONG_LOGIN', 'The login name or password is wrong.')
      if (step && !(await this.repo.useCode(q, user.id, step))) throw new AppError(401, 'WRONG_CODE', 'This code was used. Wait for the next one.', { code: 'Wait for the next code, then try again.' })
      // After the login is held, in the same order as a reset, so that the two never wait for each other.
      await this.repo.clearAttempts(q, identifier)
      const schools = await this.repo.schools(q, user.id)
      // With several schools, the person picks one after logging in.
      await this.repo.createSession(q, hashToken(token), user.id, schools.length === 1 ? schools[0]!.id : null)
    })
    return token
  }

  /** The password again, for what must not be done on a computer somebody left open. Guesses are slowed as at login. */
  private async mustKnow(ctx: Ctx, password: string, field: string) {
    const key = `change:${ctx.userId}`
    if (await this.db.tx(null, (q) => this.repo.countAttempt(q, key, 5))) throw new AppError(429, 'TOO_MANY_TRIES', 'Too many wrong passwords. Wait a few minutes, then try again.')
    const stored = (await this.db.tx(null, (q) => this.repo.passwordHash(q, ctx.userId)))!
    if (!(await checkPassword(stored.password_hash, password))) throw new AppError(400, 'WRONG_PASSWORD', 'Your current password is wrong.', { [field]: 'This is not your current password.' })
    await this.db.tx(null, (q) => this.repo.clearAttempts(q, key))
    return stored
  }
  async startSecondStep(ctx: Ctx, password: string) {
    await this.mustKnow(ctx, password, 'password')
    const secret = newSecret()
    return { secret, link: otpLink(secret, (await this.db.tx(null, (q) => this.repo.person(q, ctx.userId)))!.email) }
  }
  async confirmSecondStep(ctx: Ctx, b: { secret: string; code: string; password: string }) {
    await this.mustKnow(ctx, b.password, 'password')
    const step = stepOf(b.secret, b.code, 0)
    if (!step) throw new AppError(400, 'WRONG_CODE', 'This code does not fit. Check that the phone shows the right time.', { code: 'Try the next code.' })
    if (!(await this.db.tx(null, (q) => this.repo.setSecondStep(q, ctx.userId, b.secret, step, ctx.tokenHash)))) throw new AppError(409, 'ALREADY_ON', 'The second step is already on. Turn it off first.')
  }
  async stopSecondStep(ctx: Ctx, b: { password: string; code: string }) {
    await this.mustKnow(ctx, b.password, 'password')
    const key = `code:${ctx.userId}`
    if (await this.db.tx(null, (q) => this.repo.countAttempt(q, key, 5))) throw new AppError(429, 'TOO_MANY_TRIES', 'Too many wrong codes. Wait a few minutes, then try again.')
    const u = (await this.db.tx(null, (q) => this.repo.passwordHash(q, ctx.userId)))!
    const step = u.totp_secret && stepOf(u.totp_secret, b.code, u.totp_last)
    if (!step) throw new AppError(400, 'WRONG_CODE', 'This code is wrong or was used. Wait for the next one.', { code: 'Wait for the next code, then try again.' })
    await this.db.tx(null, async (q) => { await this.repo.stopSecondStep(q, ctx.userId); await this.repo.clearAttempts(q, key) })
  }

  /** Whoever keeps using the app stays logged in. Not the platform owner, whose login opens every school, nor someone with a temporary password. */
  async stay(ctx: Ctx) {
    return !ctx.isPlatformOwner && !ctx.mustChangePassword && this.db.tx(null, (q) => this.repo.extendSession(q, ctx.tokenHash))
  }

  logout(ctx: Ctx) {
    return this.db.tx(null, (q) => this.repo.endSession(q, ctx.tokenHash))
  }

  async changePassword(ctx: Ctx, current: string, next: string) {
    const stored = await this.mustKnow(ctx, current, 'current')
    if (stored.is_old) throw new AppError(400, 'TEMPORARY_OLD', 'This temporary password is too old. Ask for a new one.')
    if (current === next)
      throw new AppError(400, 'SAME_PASSWORD', 'Choose a password you are not using now.', { next: 'Choose a different password.' })
    const hash = await hashPassword(next)
    await this.db.tx(null, async (q) => {
      if (!(await this.repo.stillUses(q, ctx.userId, stored.password_hash))) throw new AppError(409, 'PASSWORD_RESET', 'Your password was reset just now. Log in with the new one.')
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
        secondStep: p?.second_step ?? false,
        waiting,
        staffId: ctx.staffId,
        roles: ctx.roles,
        standsIn: ctx.standsIn ? { until: await this.repo.standsUntil(q, ctx.staffId!) } : null,
        isStudent: !!ctx.studentId,
        access: ctx.access,
        owns: ctx.owns,
        school: ctx.schoolId ? { id: ctx.schoolId, ...school, ...(await this.settings.look(q, ctx.modules ?? [])) } : null,
        children,
        paused: ctx.schoolId ? null : await this.repo.paused(q, ctx.userId),
        unread: await this.repo.unread(q, ctx.userId, ctx.modules),
        schools: await this.repo.schools(q, ctx.userId),
      }
    })
  }
}
