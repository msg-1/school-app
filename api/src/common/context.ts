import { createParamDecorator, type ExecutionContext } from '@nestjs/common'
import type { Request } from 'express'
import type { Access, Area, Role } from './permissions.js'

/** Who is asking. Built once per request by AccessGuard. */
export type Ctx = {
  requestId: string
  tokenHash: string
  userId: string
  mustChangePassword: boolean
  isPlatformOwner: boolean
  schoolId: string | null
  staffId: string | null
  /** Set when this person has a child at the school. */
  guardianId: string | null
  /** Set when this person is a student here. */
  studentId: string | null
  /** Parts of the app this school uses. Null means all. */
  modules: string[] | null
  roles: Role[]
  /** Has the head's access for a time. `roles` then includes admin, but the head alone decides who is the head and who can do what. */
  standsIn: boolean
  access: Access
  /** Areas where one of their roles covers their own records, also when another role lets them see everything. */
  owns: Area[]
  /** Set on a save that may be sent twice. See Db.tx. */
  once: { key: string; used: boolean } | null
}
/** The same, on a route that has already been checked for a school. */
export type SchoolCtx = Ctx & { schoolId: string; staffId: string }
/** A parent or a student. Parents have a guardianId, students a studentId. */
export type FamilyCtx = Ctx & { schoolId: string }

export type AppRequest = Request & { requestId: string; ctx?: Ctx }

export const Who = createParamDecorator((_: unknown, host: ExecutionContext) => host.switchToHttp().getRequest<AppRequest>().ctx)
