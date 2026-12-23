import { Body, Controller, Get, HttpCode, Injectable, Post } from '@nestjs/common'
import { z } from 'zod'
import { audit } from '../audit/audit.service.js'
import { AuthRepository } from '../auth/auth.repository.js'
import { type Ctx, type SchoolCtx, Who } from '../common/context.js'
import { Db, enter, type Row, type Tx } from '../common/db.js'
import { AppError, notFound } from '../common/errors.js'
import { PlatformOwner } from '../common/guard.js'
import { id, Valid } from '../common/validate.js'
import { notify } from '../diary/notifications.js'

/** How long a school may use an approval. */
const APPROVED = `interval '3 days'`
const Decide = z.object({ userId: id, approve: z.boolean() })

/** The login behind a user, as people type it, and what they are in the school the transaction is in. No names, so that nothing about a school's people is told. */
@Injectable()
export class LoginsRepository {
  find(q: Tx, by: { name: string } | { id: string }) {
    return q.one<{ id: string; login: string; phone: string | null; email: string | null; is_platform_owner: boolean }>(
      `select id, coalesce(phone, email, upper(username)) as login, phone, email, is_platform_owner from users where ${'id' in by ? 'id = $1' : 'phone = $1 or email = $1 or username = $1'}`, ['id' in by ? by.id : by.name])
  }
  async usedAs(q: Tx, userId: string) {
    return (await q.one<{ roles: string[]; parent: boolean; student: boolean }>(
      `select coalesce((select array_agg(r.role order by r.role) from staff s join staff_roles r on r.staff_id = s.id where s.user_id = $1 and s.is_active), '{}') as roles,
         exists (select 1 from guardians g join guardian_students l on l.guardian_id = g.id join students c on c.id = l.student_id where g.user_id = $1 and c.exited_on is null) as parent,
         exists (select 1 from students c where c.user_id = $1 and c.login_on and c.exited_on is null) as student`, [userId]))!
  }
}

/** A school asks to reset a login that another school uses too. Every method here works inside the caller's transaction. */
@Injectable()
export class PasswordRequests {
  constructor(private auth: AuthRepository, private logins: LoginsRepository) {}

  async ask(q: Tx, ctx: SchoolCtx, userId: string, name: string) {
    if ((await this.logins.find(q, { id: userId }))?.is_platform_owner) throw new AppError(409, 'SHARED_LOGIN', 'This is the platform owner’s login. Only they can change it.')
    if (!(await this.add(q, ctx.schoolId, userId, ctx.userId))) throw new AppError(409, 'ALREADY_ASKED', 'You have already asked. You get an alert when the platform owner answers.')
    await audit(q, ctx, 'asked for a password reset of', 'login', userId, null, { name })
  }
  /** False when this school's earlier request is still open. */
  async add(q: Tx, schoolId: string, userId: string, askedBy: string | null) {
    // An approval that nobody used in time makes room for a new request.
    await q.rows(`update password_requests set status = 'done' where user_id = $1 and school_id = $2 and status = 'approved' and decided_at < now() - ${APPROVED}`, [userId, schoolId])
    return !!(await q.one('insert into password_requests (school_id, user_id, asked_by) values ($1, $2, $3) on conflict do nothing returning id', [schoolId, userId, askedBy]))
  }

  /** Two schools can act on one login at the same moment. They take turns. */
  hold(q: Tx, userId: string) {
    return q.rows('select pg_advisory_xact_lock(hashtext($1))', [userId])
  }
  /** Uses up an approval, or says what is missing. The platform owner needs none. */
  async use(q: Tx, ctx: SchoolCtx, userId: string) {
    await this.hold(q, userId)
    const open = await q.one<{ status: string; fresh: boolean }>(
      `select status, coalesce(decided_at > now() - ${APPROVED}, false) as fresh from password_requests where user_id = $1 and school_id = $2 and status in ('waiting', 'approved') for update`, [userId, ctx.schoolId])
    if (!ctx.isPlatformOwner && !(open?.status === 'approved' && open.fresh))
      throw open?.status === 'waiting'
        ? new AppError(409, 'WAITING', 'You have asked the platform owner. You get an alert when they answer.')
        : new AppError(409, 'NEEDS_APPROVAL', 'This login is also used at another school, so the platform owner must allow the reset.')
    await this.close(q, userId, ctx.schoolId)
  }
  /** After a reset nothing is left to ask. The other schools are told, so that nobody resets it again. */
  async close(q: Tx, userId: string, by: string | null) {
    await this.hold(q, userId)
    for (const s of await this.auth.allSchools(q, userId)) {
      await enter(q, s.id)
      const done = await q.rows(`update password_requests set status = 'done' where user_id = $1 and school_id = $2 and status in ('waiting', 'approved') returning id`, [userId, s.id])
      if (s.id === by || !done.length) continue
      const { login } = (await this.logins.find(q, { id: userId }))!
      await notify(q, s.id, await this.heads(q), 'password', `${done[0]!.id}/done`, `${login.replace(/^\+91/, '')} already has a new password, given ${by ? 'by another school they use' : 'by the platform owner'}. Nothing more to do.`, '/alerts')
    }
    if (by) await enter(q, by)
  }
  async heads(q: Tx) {
    return (await q.rows<{ user_id: string }>('select user_id from acting_heads')).map((h) => h.user_id)
  }
}

/** The platform owner's side: one entry for each login, however many schools asked. */
@Injectable()
export class RequestsService {
  constructor(private db: Db, private auth: AuthRepository, private logins: LoginsRepository, private requests: PasswordRequests) {}
  private scope = { schoolId: null, isPlatformOwner: true }

  list() {
    return this.db.tx(this.scope, async (q) => {
      const waiting = await q.rows<{ user_id: string; school_id: string; asked_at: Date; own: boolean }>(`select r.user_id, r.school_id, r.asked_at, r.asked_by is null as own from password_requests r join schools k on k.id = r.school_id and k.is_on where r.status = 'waiting' order by r.asked_at`)
      const all: Row[] = []
      for (const [userId, rows] of Map.groupBy(waiting, (r) => r.user_id)) {
        const u = (await this.logins.find(q, { id: userId }))!
        const schools = []
        for (const s of await this.auth.allSchools(q, userId)) {
          await enter(q, s.id)
          schools.push({ name: s.name, asked: rows.some((r) => r.school_id === s.id), ...(await this.logins.usedAs(q, userId)) })
        }
        all.push({ id: userId, login: u.login, phone: u.phone, email: u.email, askedAt: rows[0]!.asked_at, own: rows.some((r) => r.own), schools })
      }
      return all
    })
  }
  async decide(ctx: Ctx, userId: string, approve: boolean) {
    await this.db.tx(this.scope, async (q) => {
      await this.requests.hold(q, userId)
      const waiting = await q.rows<{ id: string; school_id: string }>(`select id, school_id from password_requests where user_id = $1 and status = 'waiting'`, [userId])
      if (!waiting.length) throw notFound('request')
      const u = (await this.logins.find(q, { id: userId }))!
      const who = u.login.replace(/^\+91/, '')
      for (const r of waiting) {
        await enter(q, r.school_id)
        await q.rows('update password_requests set status = $2, decided_by = $3, decided_at = now() where id = $1', [r.id, approve ? 'approved' : 'refused', ctx.userId])
        await audit(q, { ...ctx, schoolId: r.school_id }, approve ? 'allowed a password reset of' : 'refused a password reset of', 'login', userId, null, { login: u.login })
        await notify(q, r.school_id, await this.requests.heads(q), 'password', r.id,
          approve ? `You may now reset the password of ${who}. Reset it within 3 days, and give them the new one.` : `The platform owner did not allow a new password for ${who}.`, (await this.where(q, userId)))
      }
    })
  }
  /** The page of this school where the reset button is. */
  private async where(q: Tx, userId: string) {
    const s = await q.one('select id from staff where user_id = $1 and is_active', [userId])
    if (s) return `/staff/${s.id}`
    const c = await q.one('select c.id from students c join guardian_students l on l.student_id = c.id join guardians g on g.id = l.guardian_id where g.user_id = $1 and c.exited_on is null order by c.first_name, c.id limit 1', [userId])
    return c ? `/students/${c.id}` : '/alerts'
  }
}

@Controller('platform/password-requests')
export class RequestsController {
  constructor(private service: RequestsService) {}
  @Get() @PlatformOwner()
  list() {
    return this.service.list()
  }
  @Post() @HttpCode(204) @PlatformOwner()
  async decide(@Who() ctx: Ctx, @Body(new Valid(Decide)) b: z.infer<typeof Decide>) {
    await this.service.decide(ctx, b.userId, b.approve)
  }
}
