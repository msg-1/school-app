import { Controller, Get, HttpCode, Injectable, Post } from '@nestjs/common'
import { type Ctx, Who } from '../common/context.js'
import { Db, type Tx } from '../common/db.js'
import { LoggedIn } from '../common/guard.js'

/** Sends one alert to each person, in the same transaction as what caused it. The same `ref` is never sent twice. */
export const notify = (q: Tx, schoolId: string, userIds: string[], type: string, ref: string, body: string, link: string) =>
  q.rows(
    `insert into notifications (school_id, user_id, type, ref, body, link) select $1, u, $3, $4, $5, $6 from (select distinct unnest($2::uuid[]) as u) x
     on conflict (user_id, type, ref) do nothing`,
    [schoolId, userIds, type, ref, body.slice(0, 200), link],
  )
export const unnotify = (q: Tx, type: string, refs: string[]) => q.rows('delete from notifications where type = $1 and ref = any($2)', [type, refs])

@Injectable()
export class NotificationsService {
  constructor(private db: Db) {}
  list(ctx: Ctx) {
    return this.db.tx(ctx, (q) => q.rows('select id, type, body, link, read_at, created_at from notifications where user_id = $1 order by id desc limit 50', [ctx.userId]))
  }
  readAll(ctx: Ctx) {
    return this.db.tx(ctx, (q) => q.rows('update notifications set read_at = now() where user_id = $1 and read_at is null', [ctx.userId]))
  }
}

@Controller('notifications')
export class NotificationsController {
  constructor(private service: NotificationsService) {}
  @Get() @LoggedIn()
  list(@Who() ctx: Ctx) {
    return this.service.list(ctx)
  }
  @Post('read') @HttpCode(204) @LoggedIn()
  async read(@Who() ctx: Ctx) {
    await this.service.readAll(ctx)
  }
}
