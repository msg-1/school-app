import { type CanActivate, type ExecutionContext, Injectable, SetMetadata } from '@nestjs/common'
import { Reflector } from '@nestjs/core'
import { hashToken, readCookie } from './session.js'
import type { AppRequest } from './context.js'
import { Db } from './db.js'
import { AppError } from './errors.js'
import { accessFor, type Area, LEVELS, type Level, type Override, ownsFor, type Role } from './permissions.js'

type Rule = { kind: 'public' } | { kind: 'login' } | { kind: 'platform' } | { kind: 'admin' } | { kind: 'parent' } | { kind: 'family' } | { kind: 'area'; area: Area; level: Level }
const RULE = 'access-rule'

/** Every route needs exactly one of these. A route with none is refused, so forgetting one is safe. */
export const Public = () => SetMetadata(RULE, { kind: 'public' } satisfies Rule)
export const LoggedIn = () => SetMetadata(RULE, { kind: 'login' } satisfies Rule)
export const PlatformOwner = () => SetMetadata(RULE, { kind: 'platform' } satisfies Rule)
/** The head, and not someone who has the head's access for a time. */
export const AdminOnly = () => SetMetadata(RULE, { kind: 'admin' } satisfies Rule)
/** Only parents. The service must then check that the student is their own child. */
export const ParentOnly = () => SetMetadata(RULE, { kind: 'parent' } satisfies Rule)
/** Parents, and students for themselves. The service must check the student in the same way. */
export const ParentOrStudent = () => SetMetadata(RULE, { kind: 'family' } satisfies Rule)
/** "own" lets through people limited to their own records; the service must then filter by ctx.staffId. */
export const Needs = (area: Area, level: Exclude<Level, 'none'>) => SetMetadata(RULE, { kind: 'area', area, level } satisfies Rule)

const refused = () => new AppError(403, 'NOT_ALLOWED', 'Your role does not allow this. Ask your school admin.')

@Injectable()
export class AccessGuard implements CanActivate {
  constructor(private reflector: Reflector, private db: Db) {}

  async canActivate(host: ExecutionContext) {
    const req = host.switchToHttp().getRequest<AppRequest>()
    // Stops another website from submitting forms with this person's cookie.
    const origin = req.headers.origin
    if (req.method !== 'GET' && origin && origin.replace(/^https?:\/\//, '') !== req.headers.host)
      throw new AppError(403, 'WRONG_ORIGIN', 'This request came from another website.')

    const rule = this.reflector.get<Rule | undefined>(RULE, host.getHandler())
    if (!rule) throw refused()
    if (rule.kind === 'public') return true

    const token = readCookie(req)
    const tokenHash = token ? hashToken(token) : ''
    const s = token && (await this.db.tx(null, (q) => q.one('select * from session_context($1)', [tokenHash])))
    if (!s) throw new AppError(401, 'LOGIN_NEEDED', 'Log in to continue.')

    const roles = s.roles as Role[]
    const access = accessFor(roles, s.overrides as Override[], s.modules, s.personal)
    const key = req.headers['x-request-key']
    const ctx = (req.ctx = {
      requestId: req.requestId,
      tokenHash,
      userId: s.user_id,
      mustChangePassword: s.must_change_password,
      isPlatformOwner: s.is_platform_owner,
      schoolId: s.school_id,
      staffId: s.staff_id,
      guardianId: s.guardian_id,
      studentId: s.student_id,
      modules: s.modules,
      roles,
      standsIn: s.stands_in,
      access,
      owns: ownsFor(roles, s.overrides as Override[], access, s.personal),
      once: typeof key === 'string' && /^[\da-f]{8}(-[\da-f]{4}){3}-[\da-f]{12}$/.test(key) ? { key, used: false } : null,
    })
    if (rule.kind === 'login') return true
    if (ctx.mustChangePassword) throw new AppError(403, 'CHANGE_PASSWORD', 'Set your own password to continue.')
    if (rule.kind === 'platform') {
      if (!ctx.isPlatformOwner) throw refused()
      return true
    }
    // Another window of the same browser opened another school. What this page shows must not be saved there.
    const page = req.headers['x-school']
    if (page && page !== ctx.schoolId) throw new AppError(409, 'SCHOOL_CHANGED', ctx.schoolId ? 'You opened another school in another window. Nothing was saved. This page now shows that school.' : 'You can no longer use this school. Nothing was saved.')
    if (!ctx.schoolId) throw refused()
    if (rule.kind === 'parent' || rule.kind === 'family') {
      if (!ctx.guardianId && !(rule.kind === 'family' && ctx.studentId)) throw refused()
      return true
    }
    if (rule.kind === 'admin') {
      if (!roles.includes('admin') || ctx.standsIn) throw refused()
      return true
    }
    if (LEVELS.indexOf(ctx.access[rule.area]) < LEVELS.indexOf(rule.level)) throw refused()
    return true
  }
}
