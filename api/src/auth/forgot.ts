import { setTimeout as sleep } from 'node:timers/promises'
import { Body, Controller, HttpCode, Injectable, Post, Req } from '@nestjs/common'
import type { Request } from 'express'
import { z } from 'zod'
import { Db, enter, type Tx } from '../common/db.js'
import { Public } from '../common/guard.js'
import { PerAddress } from '../common/limits.js'
import { loginName, text, Valid } from '../common/validate.js'
import { DiaryRepository } from '../diary/diary.js'
import { notify } from '../diary/notifications.js'
import { LoginsRepository, PasswordRequests } from '../platform/requests.js'
import { StudentsRepository } from '../students/students.repository.js'
import { AuthRepository } from './auth.repository.js'

const Forgot = z.object({ login: text('your phone, email or student login') })

/** Tells the person who can reset it, inside the app, so that no email or SMS is needed. */
@Injectable()
export class ForgotService {
  constructor(
    private db: Db,
    private auth: AuthRepository,
    private logins: LoginsRepository,
    private requests: PasswordRequests,
    private students: StudentsRepository,
    private diary: DiaryRepository,
  ) {}

  /** Takes as long, and answers the same, whether or not somebody has this login. */
  async ask(typed: string) {
    // One alert a day for each login.
    await Promise.all([this.db.tx({ schoolId: null, isPlatformOwner: true }, (q) => this.tell(q, loginName(typed))), sleep(400)])
  }

  private async tell(q: Tx, name: string) {
    const u = await this.logins.find(q, { name })
    if (!u || u.is_platform_owner) return
    const schools = []
    for (const s of await this.auth.schools(q, u.id)) {
      await enter(q, s.id)
      schools.push({ id: s.id, is: await this.logins.usedAs(q, u.id) })
    }
    // A head has nobody above them in the school, so the platform owner gets this one.
    const own = schools.find((s) => s.is.roles.includes('admin'))
    if (own) {
      await enter(q, own.id)
      return this.requests.add(q, own.id, u.id, null)
    }
    for (const s of schools) {
      await enter(q, s.id)
      await this.tellSchool(q, s.id, u.id, s.is)
    }
  }

  private async tellSchool(q: Tx, schoolId: string, userId: string, is: { roles: string[]; parent: boolean }) {
    const ref = `${userId}/${await this.students.today(q)}`
    const send = (to: string[], body: string, link: string) => notify(q, schoolId, to, 'password', ref, body, link)
    if (is.roles.length) {
      const s = (await q.one(`select id, trim(first_name || ' ' || last_name) as name from staff where user_id = $1`, [userId]))!
      return send(await this.requests.heads(q), `${s.name} forgot their password. Reset it, and give them the new one.`, `/staff/${s.id}`)
    }
    const c = (await q.one(
      `select c.id, trim(c.first_name || ' ' || c.last_name) as name from students c where c.exited_on is null and (c.user_id = $1
         or c.id in (select l.student_id from guardian_students l join guardians g on g.id = l.guardian_id where g.user_id = $1)) order by c.first_name, c.id limit 1`, [userId]))!
    if (is.parent) return send(await this.requests.heads(q), `The parent of ${c.name} forgot their password. Reset it, and give them the new one.`, `/students/${c.id}`)
    await send(await this.diary.officeFor(q, c.id, 'students'), `${c.name} forgot their password. You can reset it.`, `/students/${c.id}`)
    await send((await this.students.parentsOf(q, [c.id])).map((p) => p.user_id), `${c.name} forgot their password. You can reset it.`, `/my/login?child=${c.id}`)
  }
}

@Controller('public/forgot-password')
export class ForgotController {
  private asked = new PerAddress(20, 15)
  constructor(private service: ForgotService) {}
  @Post() @HttpCode(204) @Public()
  async ask(@Body(new Valid(Forgot)) b: z.infer<typeof Forgot>, @Req() req: Request) {
    this.asked.use(req)
    await this.service.ask(b.login)
  }
}
