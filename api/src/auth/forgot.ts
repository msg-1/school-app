import { randomUUID } from 'node:crypto'
import { setTimeout as sleep } from 'node:timers/promises'
import { Body, Controller, HttpCode, Injectable, Post } from '@nestjs/common'
import { z } from 'zod'
import { Db, type Tx } from '../common/db.js'
import { Public } from '../common/guard.js'
import { loginName, text, Valid } from '../common/validate.js'
import { DiaryRepository } from '../diary/diary.js'
import { notify } from '../diary/notifications.js'
import { PlatformRepository } from '../platform/platform.js'
import { StaffRepository } from '../staff/staff.repository.js'
import { StudentsRepository } from '../students/students.repository.js'
import { AuthRepository } from './auth.repository.js'

const Forgot = z.object({ login: text('your phone, email or student login') })

/** Tells the person who can reset it, inside the app, so that no email or SMS is needed. */
@Injectable()
export class ForgotService {
  constructor(
    private db: Db,
    private auth: AuthRepository,
    private platform: PlatformRepository,
    private staff: StaffRepository,
    private students: StudentsRepository,
    private diary: DiaryRepository,
  ) {}

  /** Takes as long, and answers the same, whether or not somebody has this login. */
  async ask(typed: string) {
    // shortcut: one alert a day for each login, add a per-address limit at the proxy before public launch.
    await Promise.all([this.db.tx({ schoolId: null, isPlatformOwner: true }, (q) => this.tell(q, loginName(typed))), sleep(400)])
  }

  private async tell(q: Tx, name: string) {
    const u = await this.platform.login(q, { name })
    if (!u || u.is_platform_owner) return
    const [school, another] = await this.auth.schools(q, u.id)
    if (!school) return
    if (another) return this.tellOwner(q, u.id, 'Used at more than one school')
    await this.platform.enter(q, school.id)
    const is = await this.platform.usedAs(q, u.id)
    // A head has nobody above them in the school, and a login that another school still knows may not be reset by one.
    if (is.roles.includes('admin')) return this.tellOwner(q, u.id, `Head of ${school.name}`)
    if (!is.student && (await this.staff.isShared(q, u.id, school.id))) return this.tellOwner(q, u.id, school.name)

    const ref = `${u.id}/${await this.students.today(q)}`
    const send = (to: string[], body: string, link: string) => notify(q, school.id, to, 'password', ref, body, link)
    const heads = async () => (await this.staff.heads(q, null)).map((h) => h.user_id as string)
    const call = 'Call them on the number you have, then reset it.'
    if (is.roles.length) {
      const s = (await q.one(`select id, trim(first_name || ' ' || last_name) as name from staff where user_id = $1`, [u.id]))!
      return send(await heads(), `${s.name} forgot their password. ${call}`, `/staff/${s.id}`)
    }
    const c = (await q.one(
      `select c.id, trim(c.first_name || ' ' || c.last_name) as name from students c where c.exited_on is null and (c.user_id = $1
         or c.id in (select l.student_id from guardian_students l join guardians g on g.id = l.guardian_id where g.user_id = $1)) order by c.first_name, c.id limit 1`, [u.id]))!
    if (is.parent) return send(await heads(), `The parent of ${c.name} forgot their password. ${call}`, `/students/${c.id}`)
    await send(await this.diary.officeFor(q, c.id), `${c.name} forgot their password. You can reset it.`, `/students/${c.id}`)
    await send((await this.students.parentsOf(q, [c.id])).map((p) => p.user_id), `${c.name} forgot their password. You can reset it.`, `/my/login?child=${c.id}`)
  }

  /** Stands among the platform owner's enquiries until it is marked as done. */
  private tellOwner(q: Tx, userId: string, who: string) {
    return q.rows(
      `insert into enquiries (id, kind, name, phone, email, school, topic, message)
       select $1, 'message', 'Forgot password', coalesce(phone, ''), email, $3, 'password', 'Call them first. Then open Reset a password and enter their login.' from users u where u.id = $2
         and not exists (select 1 from enquiries e where e.topic = 'password' and e.status = 'new' and e.phone = coalesce(u.phone, '') and e.email is not distinct from u.email)`,
      [randomUUID(), userId, who],
    )
  }
}

@Controller('public/forgot-password')
export class ForgotController {
  constructor(private service: ForgotService) {}
  @Post() @HttpCode(204) @Public()
  async ask(@Body(new Valid(Forgot)) b: z.infer<typeof Forgot>) {
    await this.service.ask(b.login)
  }
}
