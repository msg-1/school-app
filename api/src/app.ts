import 'reflect-metadata'
import { randomUUID } from 'node:crypto'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { gzipSync } from 'node:zlib'
import { Module } from '@nestjs/common'
import { APP_GUARD, NestFactory } from '@nestjs/core'
import type { NestExpressApplication } from '@nestjs/platform-express'
import compression from 'compression'
import type { NextFunction, Response } from 'express'
import helmet from 'helmet'
import { AcademicsController } from './academics/academics.controller.js'
import { AcademicsRepository } from './academics/academics.repository.js'
import { AcademicsService } from './academics/academics.service.js'
import { AccountsController, AccountsRepository, AccountsService, PayslipsController } from './accounts/accounts.js'
import { AttendanceController } from './attendance/attendance.controller.js'
import { AttendanceRepository } from './attendance/attendance.repository.js'
import { AttendanceService } from './attendance/attendance.service.js'
import { AuditController, AuditService } from './audit/audit.service.js'
import { AuthController } from './auth/auth.controller.js'
import { AuthRepository } from './auth/auth.repository.js'
import { ForgotController, ForgotService } from './auth/forgot.js'
import { AuthService } from './auth/auth.service.js'
import type { AppRequest } from './common/context.js'
import { Db } from './common/db.js'
import { ErrorFilter } from './common/errors.js'
import { AccessGuard } from './common/guard.js'
import { HealthController } from './common/health.js'
import { DiaryController, DiaryRepository, DiaryService } from './diary/diary.js'
import { NotificationsController, NotificationsService } from './diary/notifications.js'
import { ExamsController, ReportsController } from './exams/exams.controller.js'
import { ExamsRepository } from './exams/exams.repository.js'
import { ExamsService } from './exams/exams.service.js'
import { FeesController } from './fees/fees.controller.js'
import { FeesRepository } from './fees/fees.repository.js'
import { FeesService } from './fees/fees.service.js'
import { HolidaysController, HolidaysRepository, HolidaysService } from './holidays/holidays.js'
import { SyllabusController, SyllabusRepository, SyllabusService } from './learning/syllabus.js'
import { TestsController, TestsRepository, TestsService } from './learning/tests.js'
import { ParentsController, ParentsService } from './parents/parents.js'
import { EnquiriesController, EnquiriesRepository, EnquiriesService } from './enquiries/enquiries.js'
import { LoginsRepository, PasswordRequests, RequestsController, RequestsService } from './platform/requests.js'
import { DeleteController, DeleteService } from './platform/delete.js'
import { PlatformController, PlatformLoginsController, PlatformRepository, PlatformService } from './platform/platform.js'
import { ProblemsController, ProblemsService } from './platform/problems.js'
import { PromotionController, PromotionRepository, PromotionService } from './promotion/promotion.js'
import { PersonalController, PersonalService } from './settings/personal.js'
import { SettingsController } from './settings/settings.controller.js'
import { SettingsRepository } from './settings/settings.repository.js'
import { SettingsService } from './settings/settings.service.js'
import { StaffController } from './staff/staff.controller.js'
import { StaffRepository } from './staff/staff.repository.js'
import { StaffService } from './staff/staff.service.js'
import { StudentsController, UpdateLinkController } from './students/students.controller.js'
import { StudentsRepository } from './students/students.repository.js'
import { StudentsService } from './students/students.service.js'
import { TransportController, TransportRepository, TransportService } from './transport/transport.js'
import { TripsController, TripsRepository, TripsService } from './transport/trips.js'
import { TimetableController, TimetableRepository, TimetableService } from './timetable/timetable.js'

export const CONTROLLERS = [
  HealthController, AuthController, ForgotController, RequestsController, PlatformController, PlatformLoginsController, DeleteController, ProblemsController, EnquiriesController, SettingsController, PersonalController, AcademicsController, StaffController, HolidaysController, AuditController,
  StudentsController, UpdateLinkController, AttendanceController, TimetableController, DiaryController, NotificationsController, ParentsController,
  FeesController, AccountsController, PayslipsController, PromotionController, SyllabusController, TestsController, ExamsController, ReportsController, TransportController, TripsController,
]

@Module({
  controllers: CONTROLLERS,
  providers: [
    { provide: APP_GUARD, useClass: AccessGuard },
    Db, AuthService, AuthRepository, ForgotService, LoginsRepository, PasswordRequests, RequestsService, PlatformService, PlatformRepository, DeleteService, ProblemsService, EnquiriesService, EnquiriesRepository, SettingsService, SettingsRepository, PersonalService,
    AcademicsService, AcademicsRepository, StaffService, StaffRepository, HolidaysService, HolidaysRepository, AuditService,
    StudentsService, StudentsRepository, AttendanceService, AttendanceRepository, TimetableService, TimetableRepository,
    DiaryService, DiaryRepository, NotificationsService, ParentsService,
    FeesService, FeesRepository, AccountsService, AccountsRepository, PromotionService, PromotionRepository,
    SyllabusService, SyllabusRepository, TestsService, TestsRepository, ExamsService, ExamsRepository, TransportService, TransportRepository, TripsService, TripsRepository,
  ],
})
export class AppModule {}

/** The names of these files change with each build, so a phone never has to ask for them again. */
const FOREVER = 'public, max-age=31536000, immutable'

export async function createApp() {
  const app = await NestFactory.create<NestExpressApplication>(AppModule, { logger: ['error', 'warn'] })
  // The HTTPS proxy stands on this computer or in its private network, and tells the visitor's own address. Nobody else is believed.
  app.set('trust proxy', ['loopback', 'linklocal', 'uniquelocal'])
  // Other sites under the same main address may still use plain http, so the HTTPS rule is for this one alone.
  app.use(helmet({ contentSecurityPolicy: { directives: { upgradeInsecureRequests: null } }, strictTransportSecurity: { maxAge: 31_536_000, includeSubDomains: false } }))
  app.use((req: AppRequest, res: Response, next: NextFunction) => {
    req.requestId = randomUUID().slice(0, 8)
    res.setHeader('X-Request-Id', req.requestId)
    if (req.path.startsWith('/api/')) res.setHeader('Cache-Control', 'no-store')
    next()
  })
  const web = resolve(import.meta.dirname, '../../web/dist')
  // Packed once at the start and kept. Packing the big files again for every visitor held everyone up when many people came at once.
  const packed = new Map(existsSync(web) ? readdirSync(resolve(web, 'assets')).filter((f) => /\.(js|css)$/.test(f)).map((f) => [`/assets/${f}`, gzipSync(readFileSync(resolve(web, 'assets', f)), { level: 9 })]) : [])
  app.use((req: AppRequest, res: Response, next: NextFunction) => {
    const file = packed.get(req.path)
    if (!file || !/\bgzip\b/.test(String(req.headers['accept-encoding']))) return next()
    res.type(req.path.endsWith('.js') ? 'js' : 'css').set({ 'Content-Encoding': 'gzip', 'Content-Length': String(file.length), Vary: 'Accept-Encoding', 'Cache-Control': FOREVER }).end(file)
  })
  // Not every way in does this: Tailscale passes everything on as it is.
  app.use(compression())
  app.setGlobalPrefix('api')
  app.useGlobalFilters(new ErrorFilter(app.get(ProblemsService)))
  // In production one server gives out both the screens and the data.
  const site = resolve(import.meta.dirname, '../../site/dist')
  if (existsSync(web)) {
    app.useStaticAssets(web, { setHeaders: (res, path) => { if (path.startsWith(resolve(web, 'assets'))) res.setHeader('Cache-Control', FOREVER) } })
    // The website with the picture guides. It can also stand on its own server.
    if (existsSync(site)) app.useStaticAssets(site, { prefix: '/site/' })
    app.use((req: AppRequest, res: Response, next: NextFunction) =>
      req.method === 'GET' && !/^\/(api|assets)\//.test(req.path) ? res.sendFile(resolve(web, 'index.html')) : next(),
    )
  }
  app.enableShutdownHooks()
  return app
}
