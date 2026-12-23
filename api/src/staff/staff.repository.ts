import { Injectable } from '@nestjs/common'
import type { Row, Tx } from '../common/db.js'

const SELECT = `select s.id, s.user_id, s.first_name, s.last_name, s.qualification, s.is_active, u.phone, u.email, u.must_change_password,
  coalesce((select array_agg(r.role order by r.role) from staff_roles r where r.staff_id = s.id), '{}') as roles
  , exists (select 1 from staff_access a where a.staff_id = s.id and a.is_full and coalesce(a.ends_at, 'infinity') > now()) as has_full
  , exists (select 1 from staff_access a where a.staff_id = s.id and not a.is_full and a.areas <> '{}' and coalesce(a.ends_at, 'infinity') > now()) as has_more
  from staff s join users u on u.id = s.user_id`

@Injectable()
export class StaffRepository {
  // shortcut: loads the whole staff list, add pages when a school passes a few hundred staff.
  list(q: Tx) {
    return q.rows(`${SELECT} order by s.is_active desc, s.first_name, s.last_name`)
  }
  find(q: Tx, id: string) {
    return q.one(`${SELECT} where s.id = $1`, [id])
  }
  findUser(q: Tx, phone: string | null, email: string | null) {
    return q.rows<{ id: string; phone: string | null; email: string | null; is_platform_owner: boolean }>('select id, phone, email, is_platform_owner from users where phone = $1 or email = $2', [phone, email])
  }
  async addUser(q: Tx, phone: string | null, email: string | null, hash: string) {
    return (await q.one<{ id: string }>('insert into users (phone, email, password_hash) values ($1, $2, $3) returning id', [phone, email, hash]))!.id
  }
  setContact(q: Tx, userId: string, phone: string | null, email: string | null) {
    return q.rows('update users set phone = $2, email = $3 where id = $1', [userId, phone, email])
  }
  /** True when the login is also used outside this school, so this school must not control it. */
  async isShared(q: Tx, userId: string, schoolId: string) {
    return (await q.one<{ shared: boolean }>('select user_is_shared($1, $2) as shared', [userId, schoolId]))!.shared
  }
  async add(q: Tx, schoolId: string, userId: string, b: Row) {
    return (await q.one<{ id: string }>(
      'insert into staff (school_id, user_id, first_name, last_name, qualification) values ($1, $2, $3, $4, $5) returning id',
      [schoolId, userId, b.firstName, b.lastName, b.qualification],
    ))!.id
  }
  update(q: Tx, id: string, b: Row) {
    return q.rows('update staff set first_name = $2, last_name = $3, qualification = $4, is_active = $5 where id = $1', [id, b.firstName, b.lastName, b.qualification, b.isActive])
  }
  async setRoles(q: Tx, schoolId: string, staffId: string, roles: string[]) {
    await q.rows('delete from staff_roles where staff_id = $1', [staffId])
    await q.rows('insert into staff_roles select $1, $2, unnest($3::text[])', [schoolId, staffId, roles])
  }
  /** Access given to this person alone. True when they had any. */
  async endAccess(q: Tx, id: string) {
    return (await q.rows('delete from staff_access where staff_id = $1 returning staff_id', [id])).length > 0
  }
  /** One staff change at a time per school, so checks such as "is there still a head?" stay true until it is saved. */
  lock(q: Tx) {
    // Not a full lock: logins and every new record point to the school, and must not wait for this or the other way round.
    return q.rows('select id from schools for no key update')
  }
  /** Anyone else who is the head now. */
  heads(q: Tx, exceptId: string | null) {
    return q.rows(`${SELECT} where s.is_active and s.id is distinct from $1 and exists (select 1 from staff_roles r where r.staff_id = s.id and r.role = 'admin')`, [exceptId])
  }
  /** Buses this person drives or looks after, now or on a changed day, in a role they would no longer have. */
  buses(q: Tx, id: string, roles: string[]) {
    return q.rows<{ name: string }>(
      `select distinct name from (select v.name, v.driver_id, v.attendant_id from vehicles v
         union all select r.name, d.driver_id, d.attendant_id from route_days d join routes r on r.id = d.route_id where d.date >= (now() at time zone 'Asia/Kolkata')::date) x
       where (x.driver_id = $1 and not 'driver' = any($2)) or (x.attendant_id = $1 and not 'attendant' = any($2)) order by name`,
      [id, roles],
    )
  }
  teaching(q: Tx, id: string) {
    return q.rows<{ name: string }>(
      `select distinct t.name || ' ' || b.name as name from batches b join standards t on t.id = b.standard_id join academic_years y on y.id = b.year_id
       left join batch_subjects x on x.batch_id = b.id
       where y.status <> 'passed' and (b.class_teacher_id = $1 or x.teacher_id = $1) order by 1`,
      [id],
    )
  }
}
