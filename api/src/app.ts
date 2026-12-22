import 'reflect-metadata'
import { randomUUID } from 'node:crypto'
import { existsSync } from 'node:fs'
import { resolve } from 'node:path'
import { Module } from '@nestjs/common'
import { APP_GUARD, NestFactory } from '@nestjs/core'
import type { NestExpressApplication } from '@nestjs/platform-express'
import type { NextFunction, Response } from 'express'
import helmet from 'helmet'
import { AcademicsController } from './academics/academics.controller.js'
import { AcademicsRepository } from './academics/academics.repository.js'
import { AcademicsService } from './academics/academics.service.js'
import { AuditController, AuditService } from './audit/audit.service.js'
import { AuthController } from './auth/auth.controller.js'
import { AuthRepository } from './auth/auth.repository.js'
import { AuthService } from './auth/auth.service.js'
import type { AppRequest } from './common/context.js'
import { Db } from './common/db.js'
import { ErrorFilter } from './common/errors.js'
import { AccessGuard } from './common/guard.js'
import { HolidaysController, HolidaysRepository, HolidaysService } from './holidays/holidays.js'
import { PlatformController, PlatformRepository, PlatformService } from './platform/platform.js'
import { SettingsController } from './settings/settings.controller.js'
import { SettingsRepository } from './settings/settings.repository.js'
import { SettingsService } from './settings/settings.service.js'
import { StaffController } from './staff/staff.controller.js'
import { StaffRepository } from './staff/staff.repository.js'
import { StaffService } from './staff/staff.service.js'

export const CONTROLLERS = [AuthController, PlatformController, SettingsController, AcademicsController, StaffController, HolidaysController, AuditController]

@Module({
  controllers: CONTROLLERS,
  providers: [
    { provide: APP_GUARD, useClass: AccessGuard },
    Db, AuthService, AuthRepository, PlatformService, PlatformRepository, SettingsService, SettingsRepository,
    AcademicsService, AcademicsRepository, StaffService, StaffRepository, HolidaysService, HolidaysRepository, AuditService,
  ],
})
export class AppModule {}

export async function createApp() {
  const app = await NestFactory.create<NestExpressApplication>(AppModule, { logger: ['error', 'warn'] })
  app.use(helmet({ contentSecurityPolicy: { directives: { upgradeInsecureRequests: null } } }))
  app.use((req: AppRequest, res: Response, next: NextFunction) => {
    req.requestId = randomUUID().slice(0, 8)
    res.setHeader('X-Request-Id', req.requestId)
    if (req.path.startsWith('/api/')) res.setHeader('Cache-Control', 'no-store')
    next()
  })
  app.setGlobalPrefix('api')
  app.useGlobalFilters(new ErrorFilter())
  // In production one server gives out both the screens and the data.
  const web = resolve(import.meta.dirname, '../../web/dist')
  if (existsSync(web)) {
    app.useStaticAssets(web)
    app.use((req: AppRequest, res: Response, next: NextFunction) =>
      req.method === 'GET' && !req.path.startsWith('/api/') ? res.sendFile(resolve(web, 'index.html')) : next(),
    )
  }
  app.enableShutdownHooks()
  return app
}
