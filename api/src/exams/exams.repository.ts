import { Injectable } from '@nestjs/common'
import { type Row, TODAY, type Tx } from '../common/db.js'
import { COUNTS } from '../attendance/attendance.repository.js'
import { TAKES } from '../learning/tests.js'

export type MarkInput = { studentId: string; status: string; theory: number; internal: number }

/** In the section now, or until the year's last day when already moved to next year. */
const MEMBER = `(e.to_date is null or e.to_date = y.ends_on)`

@Injectable()
export class ExamsRepository {
  exams(q: Tx, staffId: string | null) {
    return q.rows(
      `select x.id, x.name, x.weight, x.year_id, y.name as year, y.status, array(select distinct p.batch_id from exam_papers p where p.exam_id = x.id) as batches,
         (select count(*)::int from exam_papers p where p.exam_id = x.id) as papers
       from exams x join academic_years y on y.id = x.year_id
       where $1::uuid is null or exists (select 1 from exam_papers p join batches b on b.id = p.batch_id left join batch_subjects s on s.batch_id = p.batch_id and s.subject_id = p.subject_id
         where p.exam_id = x.id and (s.teacher_id = $1 or b.class_teacher_id = $1))
       order by y.starts_on desc, x.created_at desc`,
      [staffId],
    )
  }
  exam(q: Tx, id: string) {
    return q.one('select x.*, y.name as year, y.status from exams x join academic_years y on y.id = x.year_id where x.id = $1', [id])
  }
  async add(q: Tx, schoolId: string, yearId: string, name: string, weight: number) {
    return (await q.one<{ id: string }>('insert into exams (school_id, year_id, name, weight) values ($1, $2, $3, $4) returning id', [schoolId, yearId, name, weight]))!.id
  }
  update(q: Tx, id: string, name: string, weight: number) {
    return q.rows('update exams set name = $2, weight = $3 where id = $1', [id, name, weight])
  }
  remove(q: Tx, id: string) {
    return q.rows('delete from exams where id = $1', [id])
  }
  /** The largest share already taken in any of these sections. Holds the year, so two people cannot go over 100% together. */
  async otherWeights(q: Tx, yearId: string, examId: string | null, batchIds: string[]) {
    await q.rows('select id from academic_years where id = $1 for update', [yearId])
    return (await q.one<{ total: number }>(
      `select coalesce(max(t.total), 0)::int as total from (select p.batch_id, sum(x.weight) as total from exams x join (select distinct exam_id, batch_id from exam_papers) p on p.exam_id = x.id
         where x.year_id = $1 and x.id is distinct from $2 and p.batch_id = any($3) group by 1) t`,
      [yearId, examId, batchIds],
    ))!.total
  }
  years(q: Tx, batchIds: string[]) {
    return q.rows('select b.id, y.id as year_id, y.status from batches b join academic_years y on y.id = b.year_id where b.id = any($1)', [batchIds])
  }
  /** A paper for each subject of each section. Subjects that already have one are left alone. A subject with its own split, such as 70 + 30, gets it when the exam has the same total. */
  addPapers(q: Tx, schoolId: string, examId: string, batchIds: string[], theoryMax: number, internalMax: number) {
    return q.rows(
      `insert into exam_papers (school_id, exam_id, batch_id, subject_id, theory_max, internal_max) select $1, $2, x.batch_id, x.subject_id, case when j.theory_max + j.internal_max = $4::int + $5::int then j.theory_max else $4 end, case when j.theory_max + j.internal_max = $4::int + $5::int then j.internal_max else $5 end
       from batch_subjects x join subjects j on j.id = x.subject_id where x.batch_id = any($3)
       on conflict (exam_id, batch_id, subject_id) do nothing returning id`,
      [schoolId, examId, batchIds, theoryMax, internalMax],
    )
  }
  /** Papers with how many marks are in. With staffId, only papers they teach or whose section they lead. */
  papers(q: Tx, by: { examId?: string; paperId?: string }, staffId: string | null) {
    return q.rows(
      `select p.id, p.exam_id, p.batch_id, p.subject_id, p.theory_max, p.internal_max, x.name as exam, y.status, t.name || ' ' || b.name as section, j.name as subject, trim(s.first_name || ' ' || s.last_name) as teacher,
         bs.teacher_id, b.class_teacher_id, m.students, m.entered,
         exists (select 1 from report_cards r join enrolments e on e.student_id = r.student_id and e.batch_id = r.batch_id and ${MEMBER} where r.batch_id = p.batch_id and r.published_at is not null and (r.exam_id = p.exam_id or r.exam_id is null)) as is_published
       from exam_papers p join exams x on x.id = p.exam_id join batches b on b.id = p.batch_id join academic_years y on y.id = b.year_id join standards t on t.id = b.standard_id join courses c on c.id = t.course_id
       join subjects j on j.id = p.subject_id left join batch_subjects bs on bs.batch_id = p.batch_id and bs.subject_id = p.subject_id left join staff s on s.id = bs.teacher_id
       cross join lateral (select count(*)::int as students, count(k.student_id)::int as entered from enrolments e left join exam_marks k on k.paper_id = p.id and k.student_id = e.student_id where e.batch_id = p.batch_id and ${MEMBER} and ${TAKES}) m
       where ($1::uuid is null or p.exam_id = $1) and ($2::uuid is null or p.id = $2) and ($3::uuid is null or bs.teacher_id = $3 or b.class_teacher_id = $3)
       order by c.position, t.position, b.name, j.position, j.name`,
      [by.examId ?? null, by.paperId ?? null, staffId],
    )
  }
  updatePaper(q: Tx, id: string, theoryMax: number, internalMax: number) {
    return q.rows('update exam_papers set theory_max = $2, internal_max = $3 where id = $1', [id, theoryMax, internalMax])
  }
  /** Remarks that were typed and emptied again. */
  removeDrafts(q: Tx, examId: string) {
    return q.rows(`delete from report_cards where exam_id = $1 and published_at is null and data is null and remark = ''`, [examId])
  }
  removePaper(q: Tx, id: string) {
    return q.rows('delete from exam_papers where id = $1', [id])
  }
  highest(q: Tx, paperId: string) {
    return q.one<{ theory: number; internal: number }>('select coalesce(max(theory), 0)::float8 as theory, coalesce(max(internal), 0)::float8 as internal from exam_marks where paper_id = $1', [paperId])
  }
  /** Someone who moved here may have marks from their earlier section, out of another highest. Those are shown, but are not marks of this paper. `locked`: their own report card is published. */
  marks(q: Tx, paperId: string) {
    return q.rows(
      `select distinct on (lower(c.first_name), lower(c.last_name), c.id) c.id, trim(c.first_name || ' ' || c.last_name) as name, c.admission_no,
         case when k.paper_id = p.id then k.status end as status, case when k.paper_id = p.id then k.theory::float8 end as theory, case when k.paper_id = p.id then k.internal::float8 end as internal,
         case when k.paper_id <> p.id then case k.status when 'present' then (k.theory + k.internal)::float8 || '/' || (o.theory_max + o.internal_max) else initcap(k.status) end end as earlier,
         exists (select 1 from report_cards r where r.student_id = c.id and r.year_id = y.id and r.published_at is not null and (r.exam_id = p.exam_id or r.exam_id is null)) as locked
       from exam_papers p join batches b on b.id = p.batch_id join academic_years y on y.id = b.year_id join subjects j on j.id = p.subject_id
       join enrolments e on e.batch_id = p.batch_id and ${MEMBER} and ${TAKES} join students c on c.id = e.student_id
       left join (exam_marks k join exam_papers o on o.id = k.paper_id) on o.exam_id = p.exam_id and o.subject_id = p.subject_id and k.student_id = c.id
       where p.id = $1 order by lower(c.first_name), lower(c.last_name), c.id, (k.paper_id = p.id) desc`,
      [paperId],
    )
  }
  async saveMarks(q: Tx, schoolId: string, paperId: string, list: MarkInput[], clear: string[]) {
    await q.rows('delete from exam_marks where paper_id = $1 and student_id = any($2)', [paperId, clear])
    await q.rows(
      `insert into exam_marks select $1, $2, * from unnest($3::uuid[], $4::text[], $5::numeric[], $6::numeric[])
       on conflict (paper_id, student_id) do update set status = excluded.status, theory = excluded.theory, internal = excluded.internal`,
      [schoolId, paperId, list.map((m) => m.studentId), list.map((m) => m.status), list.map((m) => m.theory), list.map((m) => m.internal)],
    )
  }
  lockPaper(q: Tx, id: string) {
    return q.one('select id from exam_papers where id = $1 for update', [id])
  }

  // Report cards

  batch(q: Tx, id: string) {
    return q.one(
      `select b.id, b.class_teacher_id, b.year_id, c.template_key, c.pass_percent, t.name || ' ' || b.name as section, y.name as year, y.status, y.starts_on, y.ends_on, trim(s.first_name || ' ' || s.last_name) as class_teacher
       from batches b join standards t on t.id = b.standard_id join courses c on c.id = t.course_id join academic_years y on y.id = b.year_id left join staff s on s.id = b.class_teacher_id where b.id = $1`, [id])
  }
  members(q: Tx, batchId: string) {
    return q.rows(
      `select c.id, trim(c.first_name || ' ' || c.last_name) as name, c.admission_no, c.details, coalesce((select array_agg(v.subject_id) from student_electives v where v.enrolment_id = e.id), '{}') as electives
       from enrolments e join batches b on b.id = e.batch_id join academic_years y on y.id = b.year_id join students c on c.id = e.student_id where e.batch_id = $1 and ${MEMBER}
       order by lower(c.first_name), lower(c.last_name), c.id`,
      [batchId],
    )
  }
  /** Papers of a section in one exam, or in every exam that counts for the year. */
  batchPapers(q: Tx, batchId: string, examId: string | null) {
    return q.rows(
      `select p.id, p.exam_id, x.name as exam, x.weight, p.subject_id, j.name as subject, j.is_elective, j.pass_percent, j.pass_on, j.grade_only, j.part_of, p.theory_max, p.internal_max from exam_papers p join exams x on x.id = p.exam_id join subjects j on j.id = p.subject_id
       where p.batch_id = $1 and case when $2::uuid is null then x.weight > 0 else p.exam_id = $2 end order by x.created_at, x.id, j.position, j.name`,
      [batchId, examId],
    )
  }
  marksOf(q: Tx, studentIds: string[], examIds: string[], batchId: string) {
    return q.rows(
      `select distinct on (k.student_id, p.exam_id, p.subject_id) k.student_id, p.exam_id, p.subject_id, k.status, k.theory::float8 as theory, k.internal::float8 as internal, p.theory_max, p.internal_max
       from exam_marks k join exam_papers p on p.id = k.paper_id where k.student_id = any($1) and p.exam_id = any($2) order by k.student_id, p.exam_id, p.subject_id, (p.batch_id = $3) desc`,
      [studentIds, examIds, batchId],
    )
  }
  /** Days present and days held this year. A half day counts as half. */
  attendance(q: Tx, studentIds: string[], from: string, to: string) {
    return q.rows<{ student_id: string; present: number; held: number }>(
      `select student_id, sum(came)::float8 as present, count(*)::int as held from (
         select m.student_id, s.date, avg(m.is_present::int) as came from attendance_marks m join attendance_sessions s on s.id = m.session_id where m.student_id = any($1) and s.date between $2 and $3 and ${COUNTS} group by 1, 2) d group by 1`,
      [studentIds, from, to],
    )
  }
  cards(q: Tx, studentIds: string[], yearId: string, examId: string | null) {
    return q.rows('select id, student_id, batch_id, remark, data, published_at from report_cards where student_id = any($1) and year_id = $2 and exam_id is not distinct from $3', [studentIds, yearId, examId])
  }
  setRemark(q: Tx, schoolId: string, r: { studentId: string; yearId: string; examId: string | null; batchId: string; remark: string }) {
    return q.one(
      `insert into report_cards (school_id, student_id, year_id, exam_id, batch_id, remark) values ($1, $2, $3, $4, $5, $6)
       on conflict (student_id, year_id, exam_id) do update set remark = excluded.remark, batch_id = excluded.batch_id where report_cards.published_at is null returning id`,
      [schoolId, r.studentId, r.yearId, r.examId, r.batchId, r.remark],
    )
  }
  async publish(q: Tx, schoolId: string, r: { studentId: string; yearId: string; examId: string | null; batchId: string; data: Row }) {
    return (await q.one<{ id: string }>(
      `insert into report_cards (school_id, student_id, year_id, exam_id, batch_id, data, published_at) values ($1, $2, $3, $4, $5, $6, now())
       on conflict (student_id, year_id, exam_id) do update set data = excluded.data, batch_id = excluded.batch_id, published_at = now() returning id`,
      [schoolId, r.studentId, r.yearId, r.examId, r.batchId, JSON.stringify(r.data)],
    ))!.id
  }
  /** Only the cards this section made. Someone who moved here keeps the card of their old section, and it can be taken back alone. */
  withdraw(q: Tx, students: string[], yearId: string, examId: string | null, batchId: string) {
    return q.rows<{ id: string }>('update report_cards set data = null, published_at = null where student_id = any($1) and year_id = $2 and exam_id is not distinct from $3 and batch_id = $4 and published_at is not null returning id', [students, yearId, examId, batchId])
  }
  published(q: Tx, studentId: string) {
    return q.rows(`select r.id, r.batch_id, r.exam_id, r.published_at, r.data from report_cards r join academic_years y on y.id = r.year_id where r.student_id = $1 and r.published_at is not null order by y.starts_on desc, r.published_at desc`, [studentId])
  }
  async today(q: Tx) {
    return (await q.one<{ today: string }>(`select ${TODAY} as today`))!.today
  }
}
