import { type ArgumentsHost, Catch, type ExceptionFilter, HttpException } from '@nestjs/common'
import type { Response } from 'express'
import type { AppRequest } from './context.js'

/** An expected problem, shown to the user as written. `code` is stable, so it can be searched for. */
export class AppError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly fields?: Record<string, string>,
  ) {
    super(message)
  }
}

export const notFound = (what: string) => new AppError(404, 'NOT_FOUND', `This ${what} no longer exists. Refresh the page.`)

const DUPLICATES: Record<string, string> = {
  users_email_key: 'This email already belongs to another login.',
  users_phone_key: 'This phone number already belongs to another login.',
  staff_one_per_school: 'This person is already on your staff list.',
  academic_years_name: 'This academic year already exists.',
  courses_template: 'This board was already added. Refresh the page.',
  courses_name: 'You already have a board or stream with this name.',
  standards_name: 'This board already has a class with this name.',
  subjects_name: 'This class already has a subject with this name.',
  students_admission_no: 'This admission number is already used by another student.',
  vehicles_name: 'You already have a bus with this name.',
  routes_name: 'You already have a route with this name.',
  stops_name: 'This route already has a stop with this name.',
  chapters_title: 'This subject already has a chapter with this name.',
  exams_name: 'This year already has an exam with this name.',
  fee_items_name: 'This section already has a fee with this name.',
  batches_name: 'This class already has a section with this name in the same year.',
}

function translate(e: unknown): AppError | null {
  if (e instanceof AppError) return e
  if (e instanceof HttpException) {
    const status = e.getStatus()
    return new AppError(status, status === 404 ? 'NOT_FOUND' : 'BAD_REQUEST', e.message)
  }
  // The parts that read a request refuse a bad or too large one in their own way.
  const http = e as { status?: number; expose?: boolean }
  if (http.expose && http.status && http.status < 500) return new AppError(http.status, 'BAD_REQUEST', http.status === 413 ? 'This is too much to save at once. Send it in smaller parts.' : 'This request could not be read.')
  const pg = e as { code?: string; constraint?: string }
  if (pg.code === '23505') return new AppError(409, 'DUPLICATE', DUPLICATES[pg.constraint ?? ''] ?? 'This already exists.')
  if (pg.code === '23503') return new AppError(409, 'IN_USE', 'This is used elsewhere, or something it depends on was removed.')
  // A character or a date that the database cannot keep.
  if (['22021', '22P05', '22008', '22003', '22007'].includes(pg.code ?? '')) return new AppError(400, 'BAD_REQUEST', 'Something here cannot be saved. Check dates, numbers and unusual characters.')
  // The database is restarting, full, or waiting for another save.
  if (/^(08|53|57P0|57014|55000|55P03|25P0[34]|40P01)/.test(pg.code ?? '') || /ECONN|EPIPE|ENOTFOUND|EAI_AGAIN|ETIMEDOUT|EHOSTUNREACH/.test(pg.code ?? '') || /connection|timeout exceeded when trying to connect/i.test(pg.constructor === Error ? (e as Error).message : ''))
    return new AppError(503, 'BUSY', 'The app is busy for a moment. Nothing was saved. Try again in a minute.')
  if (pg.code === '22P02') return new AppError(404, 'NOT_FOUND', 'This link is not valid.')
  return null
}

@Catch()
export class ErrorFilter implements ExceptionFilter {
  /** `failed` tells the platform owner. */
  constructor(private problems: { failed(req: AppRequest, error: unknown): void }) {}
  catch(error: unknown, host: ArgumentsHost) {
    const req = host.switchToHttp().getRequest<AppRequest>()
    const res = host.switchToHttp().getResponse<Response>()
    const known = translate(error)
    // Log the route pattern, never the body: bodies hold personal details.
    if (!known || known.status >= 500) console.error(JSON.stringify({ requestId: req.requestId, route: `${req.method} ${req.route?.path ?? 'unknown'}`, error: String((error as Error)?.stack ?? error) }))
    if (!known || known.status >= 500) this.problems.failed(req, error)
    res.status(known?.status ?? 500).json({
      code: known?.code ?? 'SERVER_ERROR',
      message: known?.message ?? 'Something went wrong on our side. Nothing was saved. It is recorded for us, so you do not need to report it. Try again in a minute.',
      fields: known?.fields,
      requestId: req.requestId,
    })
  }
}
