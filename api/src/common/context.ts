import { createParamDecorator, type ExecutionContext } from '@nestjs/common'
import type { Request } from 'express'
import type { Access, Role } from './permissions.js'

/** Who is asking. Built once per request by AccessGuard. */
export type Ctx = {
  requestId: string
  tokenHash: string
  userId: string
  mustChangePassword: boolean
  isPlatformOwner: boolean
  schoolId: string | null
  staffId: string | null
  roles: Role[]
  access: Access
}
/** The same, on a route that has already been checked for a school. */
export type SchoolCtx = Ctx & { schoolId: string; staffId: string }

export type AppRequest = Request & { requestId: string; ctx?: Ctx }

export const Who = createParamDecorator((_: unknown, host: ExecutionContext) => host.switchToHttp().getRequest<AppRequest>().ctx)
