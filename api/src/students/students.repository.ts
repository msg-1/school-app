import { Injectable } from '@nestjs/common'
import { HEADLINE, type Row, TODAY, type Tx } from '../common/db.js'

/** Sections a staff member teaches, as class teacher or for a subject. */
export const taughtBy = (param: string) =>
  `(select id from batches where class_teacher_id = ${param} union select batch_id from batch_subjects where teacher_id = ${param})`

/** Each student with the logins of their parent and, when they have one, their own. */
export const FAMILY = `(select l.student_id, g.user_id from guardian_students l join guardians g on g.id = l.guardian_id
  union all select id, user_id from students where login_on)`

/**
 * `e` is where student `c` sits today. Someone already placed in a later section, or in next year, stays in this one until that day.
 * The open enrolment (`to_date is null`) is where they go next: fees, moving up and changes of section work with that one.
 */
export const SITS = `left join lateral (select x.* from enrolments x where x.student_id = c.id and (x.to_date is null or x.to_date >= ${TODAY})
    and exists (select 1 from enrolments n where n.student_id = c.id and n.to_date is null) order by x.from_date limit 1) e on true`

const FROM = `from students c ${SITS}
  left join batches b on b.id = e.batch_id left join standards t on t.id = b.standard_id left join courses o on o.id = t.course_id left join academic_years y on y.id = b.year_id`
/** The office, and the class teacher. Other teachers of the section see who is in it, but no phone, address or admission details. */
const KNOWS = (staff: string) => `(${staff}::uuid is null or b.class_teacher_id = ${staff})`
const NAME = `trim(c.first_name || ' ' || c.last_name)`

const BY_NAME = 'lower(c.first_name), lower(c.last_name), c.id'
/** Ways to put the list in order. Fixed here, never taken from a request. */
export const ORDERS = {
  az: BY_NAME, za: 'lower(c.first_name) desc, lower(c.last_name) desc, c.id', class: `o.position, t.position, b.name, ${BY_NAME}`,
  number: 'length(c.admission_no), c.admission_no', recent: `c.exited_on desc nulls last, ${BY_NAME}`,
}
export type Order = keyof typeof ORDERS

export type Search = { staffId: string | null; find: string; batchId: string | null; state: 'active' | 'past' | 'review'; page: number; sort: Order }

@Injectable()
export class StudentsRepository {
  async list(q: Tx, s: Search, size: number) {
    const where = `where ($1::uuid is null or e.batch_id in ${taughtBy('$1')})
      and ($2 = '' or ${NAME} ilike $3 or c.admission_no ilike $3 or (${KNOWS('$1')} and c.phone like $3))
      and ($4::uuid is null or e.batch_id = $4 or exists (select 1 from enrolments n where n.student_id = c.id and n.to_date is null and n.batch_id = $4))
      and case $5 when 'past' then c.exited_on is not null when 'review' then exists (select 1 from profile_updates p where p.student_id = c.id and p.status = 'pending') else c.exited_on is null end`
    // % and _ typed by a person are plain letters, not wildcards.
    const params = [s.staffId, s.find, `%${s.find.replace(/[\\%_]/g, '\\$&')}%`, s.batchId, s.state]
    const { total } = (await q.one<{ total: number }>(`select count(*)::int as total ${FROM} ${where}`, params))!
    const rows = await q.rows(
      `select c.id, ${NAME} as name, c.admission_no, case when ${KNOWS('$1')} then c.phone end as phone, c.exited_on, t.name || ' ' || b.name as section, ${HEADLINE('o', 't')} as headline,
              exists (select 1 from profile_updates p where p.student_id = c.id and p.status = 'pending') as review
       ${FROM} ${where} order by ${ORDERS[s.sort]} limit ${size} offset $6`,
      [...params, (s.page - 1) * size],
    )
    return { total, rows }
  }
  export(q: Tx, staffId: string | null) {
    return q.rows(
      `select c.admission_no, c.first_name, c.last_name, c.phone, c.email, c.address, c.joined_on, c.details, t.name as class, b.name as section, y.name as year
       ${FROM} where c.exited_on is null and ${KNOWS('$1')} order by o.position, t.position, b.name, lower(c.first_name)`,
      [staffId],
    )
  }
  find(q: Tx, id: string, staffId: string | null = null) {
    return q.one(
      `select c.*, ${NAME} as name, e.batch_id, t.name || ' ' || b.name as section, y.name as year, b.class_teacher_id,
         case when n.id <> e.id then jsonb_build_object('batchId', n.batch_id, 'section', nt.name || ' ' || nb.name, 'from', n.from_date) end as next
       ${FROM} left join enrolments n on n.student_id = c.id and n.to_date is null left join batches nb on nb.id = n.batch_id left join standards nt on nt.id = nb.standard_id where c.id = $1 and ($2::uuid is null or e.batch_id in ${taughtBy('$2')})`,
      [id, staffId],
    )
  }
  /** The open enrolment: their section now, or the one they are already placed in. Held, so that no roll call is saved from it meanwhile. */
  place(q: Tx, id: string) {
    return q.one(
      `select e.id, e.batch_id, e.from_date, t.name || ' ' || b.name as section from enrolments e join batches b on b.id = e.batch_id join standards t on t.id = b.standard_id where e.student_id = $1 and e.to_date is null for update of e`,
      [id],
    )
  }
  history(q: Tx, id: string) {
    return q.rows(
      `select t.name || ' ' || b.name as section, y.name as year, e.from_date, e.to_date from enrolments e join batches b on b.id = e.batch_id
       join standards t on t.id = b.standard_id join academic_years y on y.id = b.year_id where e.student_id = $1 order by e.from_date desc`,
      [id],
    )
  }
  async add(q: Tx, schoolId: string, b: Row) {
    return (await q.one<{ id: string }>(
      `insert into students (school_id, first_name, last_name, phone, email, address, admission_no, joined_on, details, exited_on, tc_no, exit_reason)
       values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12) returning id`,
      [schoolId, b.firstName, b.lastName, b.phone, b.email, b.address, b.admissionNo, b.joinedOn, JSON.stringify(b.details), b.exitedOn ?? null, b.tcNo ?? '', b.exitReason ?? ''],
    ))!.id
  }
  update(q: Tx, id: string, b: Row) {
    return q.rows(
      `update students set first_name = $2, last_name = $3, phone = $4, email = $5, address = $6, admission_no = $7, joined_on = $8, details = $9 where id = $1`,
      [id, b.firstName, b.lastName, b.phone, b.email, b.address, b.admissionNo, b.joinedOn, JSON.stringify(b.details)],
    )
  }
  async wasEnrolled(q: Tx, id: string) {
    return !!(await q.one('select 1 from enrolments where student_id = $1 limit 1', [id]))
  }
  setExit(q: Tx, id: string, on: string | null, tcNo: string, reason: string) {
    return q.rows('update students set exited_on = $2, tc_no = $3, exit_reason = $4 where id = $1', [id, on, tcNo, reason])
  }

  /** The section, held so it cannot be removed or closed before this is saved. */
  batch(q: Tx, id: string) {
    return q.one(
      `select b.id, b.class_teacher_id, t.name || ' ' || b.name as section, y.starts_on, y.ends_on, y.status
       from batches b join standards t on t.id = b.standard_id join academic_years y on y.id = b.year_id where b.id = $1 for share of b, y`,
      [id],
    )
  }
  enrol(q: Tx, schoolId: string, studentId: string, batchId: string, from: string) {
    return q.rows('insert into enrolments (school_id, student_id, batch_id, from_date) values ($1, $2, $3, $4)', [schoolId, studentId, batchId, from])
  }
  /** On leaving: a place in a year that has not begun is dropped, and the rest end on the last day. */
  async endEnrolments(q: Tx, studentId: string, lastDay: string) {
    await q.rows('delete from enrolments where student_id = $1 and from_date > $2', [studentId, lastDay])
    await q.rows('update enrolments set to_date = $2 where student_id = $1 and (to_date is null or to_date > $2)', [studentId, lastDay])
  }
  /** Someone who leaves stops using the bus too. */
  async endRide(q: Tx, studentId: string, lastDay: string) {
    await q.rows('delete from riders where student_id = $1 and from_date > $2', [studentId, lastDay])
    await q.rows('update riders set to_date = $2 where student_id = $1 and (to_date is null or to_date > $2)', [studentId, lastDay])
  }
  /** Ends the open enrolment the day before, or on the day itself when leaving the school. */
  closeEnrolment(q: Tx, studentId: string, lastDay: string) {
    return q.rows('update enrolments set to_date = $2 where student_id = $1 and to_date is null', [studentId, lastDay])
  }
  /** Drops the place of the coming year and opens the one before it again. */
  async undoMoveUp(q: Tx, enrolmentId: string) {
    const [e] = await q.rows('delete from enrolments where id = $1 returning student_id', [enrolmentId])
    await q.rows('update enrolments set to_date = null where id = (select id from enrolments where student_id = $1 order by from_date desc limit 1)', [e!.student_id])
  }
  async moveEnrolment(q: Tx, enrolmentId: string, batchId: string, from: string) {
    await q.rows('delete from student_electives where enrolment_id = $1', [enrolmentId])
    await q.rows('update enrolments set batch_id = $2, from_date = $3 where id = $1', [enrolmentId, batchId, from])
  }
  firstPlace(q: Tx, studentId: string) {
    return q.one(`select e.id, e.from_date, e.to_date, y.starts_on, y.ends_on from enrolments e join batches b on b.id = e.batch_id join academic_years y on y.id = b.year_id where e.student_id = $1 order by e.from_date, e.to_date limit 1`, [studentId])
  }
  markedBefore(q: Tx, studentId: string, date: string) {
    return q.one('select 1 from attendance_marks m join attendance_sessions s on s.id = m.session_id where m.student_id = $1 and s.date < $2 limit 1', [studentId, date])
  }
  /** The place before the open one. */
  placeBefore(q: Tx, studentId: string) {
    return q.one<{ id: string; batch_id: string; from_date: string; to_date: string }>('select id, batch_id, from_date, to_date from enrolments where student_id = $1 and to_date is not null order by from_date desc limit 1', [studentId])
  }
  endPlace(q: Tx, id: string, on: string) {
    return q.rows('update enrolments set to_date = $2 where id = $1', [id, on])
  }
  startPlace(q: Tx, id: string, on: string) {
    return q.rows('update enrolments set from_date = $2 where id = $1', [id, on])
  }
  /** Someone who comes back to a section takes the electives they had there. */
  keepElectives(q: Tx, studentId: string) {
    return q.rows(
      `insert into student_electives select v.school_id, n.id, v.subject_id from enrolments n join student_electives v on v.enrolment_id = (
         select o.id from enrolments o where o.student_id = n.student_id and o.batch_id = n.batch_id and o.id <> n.id order by o.from_date desc limit 1)
       where n.student_id = $1 and n.to_date is null on conflict do nothing`, [studentId])
  }
  markedOnOrAfter(q: Tx, studentId: string, date: string) {
    return q.one('select 1 from attendance_marks m join attendance_sessions s on s.id = m.session_id where m.student_id = $1 and s.date >= $2 limit 1', [studentId, date])
  }

  /** Makes this login the only parent login for the student. */
  async setGuardian(q: Tx, schoolId: string, studentId: string, userId: string | null) {
    await q.rows('delete from guardian_students where student_id = $1', [studentId])
    if (!userId) return
    await q.rows('insert into guardians (school_id, user_id) values ($1, $2) on conflict do nothing', [schoolId, userId])
    await q.rows('insert into guardian_students select school_id, id, $2 from guardians where user_id = $1', [userId, studentId])
  }
  guardian(q: Tx, studentId: string) {
    return q.one<{ user_id: string; phone: string; must_change_password: boolean; is_staff: boolean }>(
      `select u.id as user_id, u.phone, u.must_change_password, exists (select 1 from staff s where s.user_id = u.id and s.is_active) as is_staff
       from guardian_students l join guardians g on g.id = l.guardian_id join users u on u.id = g.user_id where l.student_id = $1`,
      [studentId],
    )
  }
  parentsOf(q: Tx, studentIds: string[]) {
    return q.rows<{ student_id: string; user_id: string }>(
      'select l.student_id, g.user_id from guardian_students l join guardians g on g.id = l.guardian_id where l.student_id = any($1)',
      [studentIds],
    )
  }

  /** For news that both the parent and the student should get. */
  familyOf(q: Tx, studentIds: string[]) {
    return q.rows<{ student_id: string; user_id: string }>(`select * from ${FAMILY} f where student_id = any($1)`, [studentIds])
  }

  /** Students of a section who have no working login. Held, so that two people cannot make them at the same time. */
  withoutLogin(q: Tx, batchId: string) {
    return q.rows<{ id: string; name: string; user_id: string | null }>(
      `select c.id, ${NAME} as name, c.user_id from students c where not c.login_on and c.exited_on is null
         and c.id in (select k.id from students k ${SITS.replaceAll('c.id', 'k.id')} where e.batch_id = $1) order by ${BY_NAME} for update of c`,
      [batchId],
    )
  }
  /** Makes the student's own login, or turns it on again. It keeps its name even when the admission number changes later. */
  async setLogin(q: Tx, studentId: string, hash: string) {
    // Spaces are left out, as they are when someone logs in. Two numbers that then look the same get different ends.
    await q.rows(
      `with n as (select s.code || '-' || lower(regexp_replace(c.admission_no, '\\s', '', 'g')) as name from students c join schools s on s.id = c.school_id where c.id = $1 and c.user_id is null),
         made as (insert into users (username, password_hash) select case when exists (select 1 from users u where u.username = n.name) then n.name || '-' || left($1::text, 4) else n.name end, $2 from n returning id)
       update students set user_id = made.id from made where students.id = $1`,
      [studentId, hash],
    )
    return (await q.one<{ user_id: string; username: string }>(
      'update students c set login_on = true from users u where c.id = $1 and u.id = c.user_id returning c.user_id, u.username', [studentId]))!
  }
  loginOf(q: Tx, studentId: string) {
    return q.one<{ user_id: string; username: string; login_on: boolean; must_change_password: boolean }>(
      'select c.user_id, u.username, c.login_on, u.must_change_password from students c join users u on u.id = c.user_id where c.id = $1 for update of c', [studentId])
  }
  loginOff(q: Tx, studentId: string) {
    return q.rows('update students set login_on = false where id = $1', [studentId])
  }

  addLink(q: Tx, hash: string, schoolId: string, studentId: string) {
    return q.rows(`insert into update_links values ($1, $2, $3, now() + interval '48 hours')`, [hash, schoolId, studentId])
  }
  removeLinks(q: Tx, studentId: string) {
    return q.rows('delete from update_links where student_id = $1 returning student_id', [studentId])
  }
  linkTarget(q: Tx, hash: string) {
    return q.one<{ school_id: string; student_id: string }>('select * from update_link_target($1)', [hash])
  }
  pending(q: Tx, studentId: string) {
    return q.one('select id, changes, submitted_at, submitted_by is not null as by_login from profile_updates where student_id = $1 and status = $2 for update', [studentId, 'pending'])
  }
  async submit(q: Tx, schoolId: string, studentId: string, changes: Row, userId: string | null) {
    await q.rows(
      `insert into profile_updates (school_id, student_id, changes, submitted_by) values ($1, $2, $3, $4)
       on conflict (student_id) where status = 'pending' do update set changes = profile_updates.changes || excluded.changes, submitted_by = excluded.submitted_by, submitted_at = now()`,
      [schoolId, studentId, JSON.stringify(changes), userId],
    )
  }
  /** A parent may empty what they sent, until the school has looked at it. */
  async takeBack(q: Tx, studentId: string, keys: string[]) {
    await q.rows(`update profile_updates set changes = changes - $2::text[] where student_id = $1 and status = 'pending'`, [studentId, keys])
    return (await q.rows(`update profile_updates set status = 'rejected', reviewed_by = submitted_by where student_id = $1 and status = 'pending' and changes = '{}' returning id`, [studentId])).length > 0
  }
  review(q: Tx, id: string, status: 'accepted' | 'rejected', userId: string) {
    return q.rows('update profile_updates set status = $2, reviewed_by = $3 where id = $1', [id, status, userId])
  }

  electives(q: Tx, batchId: string) {
    return q.rows(`select j.id, j.name from batch_subjects x join subjects j on j.id = x.subject_id where x.batch_id = $1 and j.is_elective order by j.position`, [batchId])
  }
  electiveChoices(q: Tx, batchId: string) {
    return q.rows(
      `select c.id, ${NAME} as name, coalesce(array_agg(x.subject_id) filter (where x.subject_id is not null), '{}') as subjects
       from enrolments e join students c on c.id = e.student_id left join student_electives x on x.enrolment_id = e.id
       where e.batch_id = $1 and e.to_date is null group by c.id order by lower(c.first_name), lower(c.last_name)`,
      [batchId],
    )
  }
  setElective(q: Tx, schoolId: string, batchId: string, studentId: string, subjectId: string, on: boolean) {
    const open = `select $1::uuid, e.id, x.subject_id from enrolments e join batch_subjects x on x.batch_id = e.batch_id join subjects j on j.id = x.subject_id and j.is_elective
      where e.batch_id = $2 and e.student_id = $3 and e.to_date is null and x.subject_id = $4`
    return on
      ? q.rows(`insert into student_electives ${open} on conflict do nothing`, [schoolId, batchId, studentId, subjectId])
      : q.rows(`delete from student_electives d using (${open}) o (s, e, j) where d.school_id = o.s and d.enrolment_id = o.e and d.subject_id = o.j`, [schoolId, batchId, studentId, subjectId])
  }
  async today(q: Tx) {
    return (await q.one<{ today: string }>(`select ${TODAY} as today`))!.today
  }
}
