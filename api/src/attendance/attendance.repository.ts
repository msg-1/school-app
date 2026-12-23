import { Injectable } from '@nestjs/common'
import { type Row, TODAY, type Tx } from '../common/db.js'

/** A day that became a holiday after attendance was taken no longer counts. The marks stay, and count again when the holiday is removed. `s` is the session. */
export const COUNTS = `not exists (select 1 from holidays h where s.date between h.from_date and h.to_date)`
/** Marks from after someone's last day, when an exit is recorded late, do not count. */
const WAS_HERE = `exists (select 1 from enrolments e where e.batch_id = s.batch_id and e.student_id = m.student_id and s.date between e.from_date and coalesce(e.to_date, 'infinity'))`

export type StaffMark = { staffId: string; status: string; remarks: string }

@Injectable()
export class AttendanceRepository {
  async today(q: Tx) {
    return (await q.one<{ today: string }>(`select ${TODAY} as today`))!.today
  }
  /** With `passed`, also those of finished years, for reading. */
  batches(q: Tx, staffId: string | null, passed = false) {
    return q.rows(
      `select b.id, t.name || ' ' || b.name as section, b.class_teacher_id, y.starts_on, y.ends_on, y.status
       from batches b join standards t on t.id = b.standard_id join courses c on c.id = t.course_id join academic_years y on y.id = b.year_id
       where (y.status = 'current' or $2) and ($1::uuid is null or b.class_teacher_id = $1 or exists (select 1 from batch_subjects x where x.batch_id = b.id and x.teacher_id = $1))
       order by c.position, t.position, b.name`,
      [staffId, passed],
    )
  }
  /** Holidays touching the range. */
  holidays(q: Tx, from: string, to: string) {
    return q.rows<{ from_date: string; to_date: string; reason: string }>('select from_date, to_date, reason from holidays where from_date <= $2 and to_date >= $1', [from, to])
  }
  /** Everyone enrolled at any time in the range, with their dates there. */
  enrolled(q: Tx, batchId: string, from: string, to: string) {
    return q.rows(
      `select c.id, trim(c.first_name || ' ' || c.last_name) as name, min(e.from_date) as from_date, case when bool_or(e.to_date is null) then null else max(e.to_date) end as to_date
       from enrolments e join students c on c.id = e.student_id where e.batch_id = $1 and e.from_date <= $3 and (e.to_date is null or e.to_date >= $2)
       group by c.id order by lower(c.first_name), lower(c.last_name)`,
      [batchId, from, to],
    )
  }
  /** Nobody moves out of the section while its attendance is saved. */
  hold(q: Tx, batchId: string) {
    return q.rows('select id from enrolments where batch_id = $1 and to_date is null order by id for share', [batchId])
  }
  sessions(q: Tx, batchId: string, from: string, to: string) {
    return q.rows(
      `select s.id, s.date, s.number, s.is_cover, s.saved_at, trim(p.first_name || ' ' || p.last_name) as taken_by
       from attendance_sessions s left join staff p on p.user_id = s.taken_by and p.school_id = s.school_id
       where s.batch_id = $1 and s.date between $2 and $3 order by s.date, s.number`,
      [batchId, from, to],
    )
  }
  /** Sessions attended and held, per student and day. */
  marks(q: Tx, batchId: string, from: string, to: string) {
    return q.rows<{ student_id: string; date: string; present: number; held: number }>(
      `select m.student_id, s.date, count(*) filter (where m.is_present)::int as present, count(*)::int as held
       from attendance_marks m join attendance_sessions s on s.id = m.session_id where s.batch_id = $1 and s.date between $2 and $3 and ${COUNTS} and ${WAS_HERE} group by 1, 2`,
      [batchId, from, to],
    )
  }
  studentMarks(q: Tx, studentId: string, from: string, to: string) {
    return q.rows<{ date: string; present: number; held: number }>(
      `select s.date, count(*) filter (where m.is_present)::int as present, count(*)::int as held
       from attendance_marks m join attendance_sessions s on s.id = m.session_id where m.student_id = $1 and s.date between $2 and $3 and ${COUNTS} group by 1`,
      [studentId, from, to],
    )
  }
  sessionMarks(q: Tx, sessionId: string) {
    return q.rows<{ student_id: string; is_present: boolean }>('select student_id, is_present from attendance_marks where session_id = $1', [sessionId])
  }
  /** Who of these is marked absent in any session of the day. */
  async absentOn(q: Tx, studentIds: string[], date: string) {
    return (await q.rows<{ id: string }>('select distinct m.student_id as id from attendance_marks m join attendance_sessions s on s.id = m.session_id where m.student_id = any($1) and s.date = $2 and not m.is_present', [studentIds, date])).map((r) => r.id)
  }
  leave(q: Tx, studentIds: string[], date: string) {
    return q.rows<{ student_id: string; reason: string }>(
      'select student_id, max(reason) as reason from leave_notices where student_id = any($1) and not cancelled and $2 between from_date and to_date group by 1',
      [studentIds, date],
    )
  }
  /** Saves or replaces one session. The unique key makes two teachers saving at once end as one session. */
  async save(q: Tx, schoolId: string, batchId: string, date: string, number: number, userId: string, isCover: boolean, marks: { id: string; present: boolean }[]) {
    const { id } = (await q.one<{ id: string }>(
      `insert into attendance_sessions (school_id, batch_id, date, number, taken_by, is_cover) values ($1, $2, $3, $4, $5, $6)
       on conflict (batch_id, date, number) do update set taken_by = excluded.taken_by, is_cover = excluded.is_cover, saved_at = now() returning id`,
      [schoolId, batchId, date, number, userId, isCover],
    ))!
    await q.rows('delete from attendance_marks where session_id = $1', [id])
    await q.rows('insert into attendance_marks select $1, $2, * from unnest($3::uuid[], $4::boolean[])', [schoolId, id, marks.map((m) => m.id), marks.map((m) => m.present)])
  }
  summary(q: Tx, date: string, staffId: string | null) {
    return q.rows(
      `with day as (
         select s.batch_id, m.student_id, bool_or(m.is_present) as came from attendance_sessions s join attendance_marks m on m.session_id = s.id where s.date = $1
           and ${COUNTS} and ${WAS_HERE} group by 1, 2)
       select b.id, t.name || ' ' || b.name as section,
         (select count(distinct e.student_id)::int from enrolments e where e.batch_id = b.id and e.from_date <= $1 and (e.to_date is null or e.to_date >= $1)) as students,
         (select count(*)::int from attendance_sessions s where s.batch_id = b.id and s.date = $1) as taken,
         (select count(*)::int from day d where d.batch_id = b.id and d.came) as present,
         (select count(*)::int from day d where d.batch_id = b.id and not d.came) as absent
       from batches b join standards t on t.id = b.standard_id join courses c on c.id = t.course_id join academic_years y on y.id = b.year_id
       where $1 between y.starts_on and y.ends_on
         and ($2::uuid is null or b.class_teacher_id = $2 or exists (select 1 from batch_subjects x where x.batch_id = b.id and x.teacher_id = $2))
       order by c.position, t.position, b.name`,
      [date, staffId],
    )
  }

  staffDay(q: Tx, date: string) {
    return q.rows(
      `select s.id, trim(s.first_name || ' ' || s.last_name) as name, a.status, coalesce(a.remarks, '') as remarks
       from staff s left join staff_attendance a on a.staff_id = s.id and a.date = $1 where s.is_active or a.staff_id is not null order by lower(s.first_name), lower(s.last_name)`,
      [date],
    )
  }
  saveStaff(q: Tx, schoolId: string, date: string, marks: StaffMark[]) {
    return q.rows(
      `insert into staff_attendance select $1, x.id, $2, x.status, x.remarks from unnest($3::uuid[], $4::text[], $5::text[]) as x (id, status, remarks)
       on conflict (staff_id, date) do update set status = excluded.status, remarks = excluded.remarks`,
      [schoolId, date, marks.map((m) => m.staffId), marks.map((m) => m.status), marks.map((m) => m.remarks)],
    )
  }

  leaveNotices(q: Tx, studentId: string) {
    return q.rows(`select id, from_date, to_date, reason, to_date >= ${TODAY} as open from leave_notices where student_id = $1 and not cancelled order by from_date desc limit 20`, [studentId])
  }
  addLeave(q: Tx, schoolId: string, studentId: string, l: Row, userId: string) {
    return q.one<{ id: string }>('insert into leave_notices (school_id, student_id, from_date, to_date, reason, sent_by) values ($1, $2, $3, $4, $5, $6) returning id', [schoolId, studentId, l.from, l.to, l.reason, userId])
  }
  cancelLeave(q: Tx, studentId: string, id: string) {
    return q.one(`update leave_notices set cancelled = true where id = $1 and student_id = $2 and not cancelled and to_date >= ${TODAY} returning from_date, to_date`, [id, studentId])
  }
}
