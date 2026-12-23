import { Injectable } from '@nestjs/common'
import { TODAY, type Tx } from '../common/db.js'
import type { SchoolCtx } from '../common/context.js'

export type SettingRow = { id: string; key: string; value: unknown; effective_from: string }

@Injectable()
export class SettingsRepository {
  /** The value in force today for every key the school has ever changed. */
  current(q: Tx) {
    return q.rows<SettingRow>(
      `select distinct on (key) id, key, value, effective_from from settings where effective_from <= ${TODAY}
       order by key, effective_from desc, id desc`,
    )
  }
  /** What the platform owner gave the school. */
  async given(q: Tx) {
    return (await q.one<{ features: string[] }>('select features from schools where id = current_school()'))!.features
  }
  setGiven(q: Tx, features: string[]) {
    return q.rows('update schools set features = $1 where id = current_school()', [features])
  }
  boards(q: Tx) {
    return q.rows<{ template_key: string | null }>('select distinct template_key from courses')
  }
  scheduled(q: Tx) {
    return q.rows<SettingRow>(
      `select distinct on (key, effective_from) id, key, value, effective_from from settings where effective_from > ${TODAY}
       order by key, effective_from, id desc`,
    )
  }
  history(q: Tx, key: string) {
    return q.rows(
      `select v.id, v.value, v.effective_from, v.created_at, coalesce(trim(s.first_name || ' ' || s.last_name), case when exists (select 1 from users u where u.id = v.changed_by and u.is_platform_owner) then 'Platform owner' else 'Someone who was deleted' end) as who
       from settings v left join staff s on s.user_id = v.changed_by and s.school_id = v.school_id
       where v.key = $1 order by v.id desc limit 50`,
      [key],
    )
  }
  /** Every change, the one that applies latest first. */
  over(q: Tx, key: string) {
    return q.rows<SettingRow>('select id, key, value, effective_from from settings where key = $1 order by effective_from desc, id desc', [key])
  }
  /** The newest change when it is still planned, else the one that applies now. */
  latest(q: Tx, key: string) {
    return q.one<SettingRow>(
      `select id, key, value, effective_from from settings s where key = $1 and (effective_from <= ${TODAY} or id = (select max(id) from settings where key = $1))
       order by effective_from > ${TODAY} desc, effective_from desc, id desc limit 1`, [key])
  }
  /** What applied on that date before the given change was made. */
  before(q: Tx, key: string, id: string, on: string) {
    return q.one<SettingRow>(
      `select id, key, value, effective_from from settings where key = $1 and (effective_from, id) < ($3::date, $2::bigint)
       order by effective_from desc, id desc limit 1`,
      [key, id, on],
    )
  }
  /** Takes back a change that has not started. The database refuses any other. */
  cancelPlan(q: Tx, id: string) {
    return q.one(`delete from settings where id = $1 and effective_from > ${TODAY} returning id`, [id])
  }
  add(q: Tx, ctx: Pick<SchoolCtx, 'schoolId' | 'userId'>, key: string, value: unknown, from: string | null) {
    return q.one<{ effective_from: string }>(
      `insert into settings (school_id, key, value, effective_from, changed_by)
       values ($1, $2, $3, greatest(coalesce($4::date, ${TODAY}), ${TODAY}), $5) returning effective_from`,
      [ctx.schoolId, key, JSON.stringify(value), from, ctx.userId],
    )
  }
  overrides(q: Tx) {
    return q.rows('select role, area, access from role_permissions')
  }
  async setPermission(q: Tx, schoolId: string, role: string, area: string, access: string) {
    await q.rows(
      `insert into role_permissions values ($1, $2, $3, $4) on conflict (school_id, role, area) do update set access = excluded.access`,
      [schoolId, role, area, access],
    )
  }
}
