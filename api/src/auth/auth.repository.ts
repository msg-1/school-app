import { SHOWN } from '../diary/notifications.js'
import { Injectable } from '@nestjs/common'
import type { Tx } from '../common/db.js'
import { SITS } from '../students/students.repository.js'
import { SESSION_DAYS } from '../common/session.js'

@Injectable()
export class AuthRepository {
  findLogin(q: Tx, identifier: string) {
    return q.one<{ id: string; password_hash: string }>('select id, password_hash from users where email = $1 or phone = $1 or username = $1', [identifier])
  }
  passwordHash(q: Tx, userId: string) {
    return q.one<{ password_hash: string }>('select password_hash from users where id = $1', [userId])
  }
  /** Holds the login, so that a check of its password and a reset cannot cross. */
  async stillUses(q: Tx, userId: string, hash: string) {
    return (await q.one<{ password_hash: string }>('select password_hash from users where id = $1 for update', [userId]))?.password_hash === hash
  }
  /** Counts this try before the password is checked, so many tries at once cannot slip through. True when locked. */
  async countAttempt(q: Tx, identifier: string) {
    await q.rows(`delete from login_attempts where last_at < now() - interval '1 day'`)
    await q.rows('insert into login_attempts (identifier, failures) values ($1, 0) on conflict do nothing', [identifier])
    const a = await q.one<{ locked: boolean | null }>('select locked_until > now() as locked from login_attempts where identifier = $1 for update', [identifier])
    if (a?.locked) return true
    // From the fifth wrong try: 1 minute, then 2, 4, 8 and at most 15.
    await q.rows(
      `update login_attempts set failures = failures + 1, last_at = now(),
         locked_until = case when failures >= 4 then now() + least(15, power(2, least(failures, 20) - 4)) * interval '1 minute' end
       where identifier = $1`,
      [identifier],
    )
    return false
  }
  clearAttempts(q: Tx, identifier: string) {
    return q.rows('delete from login_attempts where identifier = $1', [identifier])
  }
  schools(q: Tx, userId: string) {
    return q.rows<{ id: string; name: string }>('select * from user_schools($1)', [userId])
  }
  /** The same, with those that are paused. */
  allSchools(q: Tx, userId: string) {
    return q.rows<{ id: string; name: string }>('select id, name from member_schools($1)', [userId])
  }
  /** A school of theirs that is paused. Only the head is told that the payment is missing. */
  paused(q: Tx, userId: string) {
    return q.one<{ name: string; unpaid: boolean }>(`select name, is_head and pause_reason = 'payment' as unpaid from member_schools($1) where not is_on limit 1`, [userId])
  }
  async createSession(q: Tx, tokenHash: string, userId: string, schoolId: string | null) {
    await q.rows('delete from sessions where user_id = $1 and expires_at < now()', [userId])
    await q.rows(`insert into sessions values ($1, $2, $3, now() + $4 * interval '1 day')`, [tokenHash, userId, schoolId, SESSION_DAYS])
  }
  useSchool(q: Tx, tokenHash: string, schoolId: string | null) {
    return q.rows('update sessions set active_school_id = $2 where token_hash = $1', [tokenHash, schoolId])
  }
  endSession(q: Tx, tokenHash: string) {
    return q.rows('delete from sessions where token_hash = $1', [tokenHash])
  }
  /** Ends every other session, so a stolen login stops working. */
  async setPassword(q: Tx, userId: string, hash: string, temporary: boolean, keepSession = '') {
    await q.rows('update users set password_hash = $2, must_change_password = $3 where id = $1', [userId, hash, temporary])
    // Whoever forgot the password has often tried too many times. The new one must work at once.
    if (temporary) await q.rows('delete from login_attempts a using users u where u.id = $1 and a.identifier in (u.phone, u.email, u.username)', [userId])
    await q.rows('delete from sessions where user_id = $1 and token_hash <> $2', [userId, keepSession])
  }
  endSessions(q: Tx, userId: string) {
    return q.rows('delete from sessions where user_id = $1', [userId])
  }
  /** Says whether this was the first time. */
  async setTourSeen(q: Tx, userId: string) {
    return (await q.rows('update users set tour_seen = true where id = $1 and not tour_seen returning id', [userId])).length > 0
  }
  /** The parent's children, or the student alone, and how many alerts they have not opened. Needs a school. */
  children(q: Tx, guardianId: string | null, studentId: string | null) {
    return q.rows(
      `select c.id, trim(c.first_name || ' ' || c.last_name) as name, t.name || ' ' || b.name as section
       from students c ${SITS}
       left join batches b on b.id = e.batch_id left join standards t on t.id = b.standard_id
       where (c.id = $2 or c.id in (select l.student_id from guardian_students l where l.guardian_id = $1)) and c.exited_on is null order by c.first_name`,
      [guardianId, studentId],
    )
  }
  async unread(q: Tx, userId: string, modules: string[] | null) {
    return (await q.one<{ n: number }>(`select count(*)::int as n from notifications where user_id = $1 and read_at is null and ${SHOWN('$2')}`, [userId, modules]))!.n
  }
  /** What waits for the platform owner. */
  async waiting(q: Tx) {
    return (await q.one<{ passwords: number; enquiries: number; problems: number }>(
      `select (select count(distinct r.user_id)::int from password_requests r join schools k on k.id = r.school_id and k.is_on where r.status = 'waiting') as passwords, (select count(*)::int from enquiries where status = 'new') as enquiries, (select count(*)::int from problems where fixed_at is null) as problems`))!
  }
  /** Until when they have the head's access. Empty when the head must stop it. */
  async standsUntil(q: Tx, staffId: string) {
    return (await q.one<{ ends_at: string | null }>('select ends_at from staff_access where staff_id = $1 and is_full', [staffId]))?.ends_at ?? null
  }
  schoolName(q: Tx) {
    return q.one<{ name: string; phone: string }>('select name, phone from schools where id = current_school()')
  }
  person(q: Tx, userId: string) {
    return q.one(
      `select u.email, u.phone, u.tour_seen, s.first_name, s.last_name
       from users u left join staff s on s.user_id = u.id where u.id = $1`,
      [userId],
    )
  }
}
