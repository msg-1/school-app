import { Controller, Get, Injectable, Query } from '@nestjs/common'
import { type SchoolCtx, Who } from '../common/context.js'
import { Db, type Row, type Tx } from '../common/db.js'
import { Needs } from '../common/guard.js'

/** Records who changed what. Call it inside the same transaction as the change, so neither is saved without the other. */
export const audit = (q: Tx, ctx: Pick<SchoolCtx, 'schoolId' | 'userId' | 'requestId'>, action: string, entity: string, entityId: string, before: Row | null, after: Row | null) =>
  q.rows(
    `insert into audit_log (school_id, user_id, request_id, action, entity, entity_id, before, after) values ($1, $2, $3, $4, $5, $6, $7, $8)`,
    [ctx.schoolId, ctx.userId, ctx.requestId, action, entity, entityId, before && JSON.stringify(before), after && JSON.stringify(after)],
  )

@Injectable()
export class AuditService {
  constructor(private db: Db) {}
  /** Newest first, 50 at a time. `beforeId` continues from the last row shown. */
  list(ctx: SchoolCtx, beforeId?: string) {
    return this.db.tx(ctx, (q) =>
      q.rows(
        `select a.id, a.action, a.entity, a.entity_id, a.before, a.after, a.created_at, a.request_id,
                coalesce(nullif(trim(s.first_name || ' ' || s.last_name), ''),
                  case when exists (select 1 from guardians g where g.user_id = a.user_id) then 'Parent' when exists (select 1 from students c where c.user_id = a.user_id) then 'Student' when exists (select 1 from users u where u.id = a.user_id and u.is_platform_owner) then 'Platform owner' else 'Someone who was deleted' end) as who
         from audit_log a left join staff s on s.user_id = a.user_id and s.school_id = a.school_id
         where $1::bigint is null or a.id < $1 order by a.id desc limit 50`,
        [beforeId && /^\d{1,18}$/.test(beforeId) ? beforeId : null],
      ),
    )
  }
}

@Controller('audit')
export class AuditController {
  constructor(private service: AuditService) {}
  @Get() @Needs('audit', 'view')
  list(@Who() ctx: SchoolCtx, @Query('before') before?: string) {
    return this.service.list(ctx, before)
  }
}
