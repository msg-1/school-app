import { Injectable } from '@nestjs/common'
import type { SubjectInput } from './templates.js'
import { NAMES, type Row, TODAY, type Tx } from '../common/db.js'

/** The parts of the structure that share the same rename and delete steps. Names are fixed here, never taken from a request. */
export type Part = 'courses' | 'standards' | 'subjects'

@Injectable()
export class AcademicsRepository {
  school(q: Tx) {
    return q.one('select id, name, registration_no, phone, email, address, pack from schools')
  }
  updateSchool(q: Tx, b: Row) {
    return q.rows('update schools set name = $1, registration_no = $2, phone = $3, email = $4, address = $5', [b.name, b.registrationNo, b.phone, b.email, b.address])
  }

  years(q: Tx) {
    return q.rows(`select y.id, y.name, y.starts_on, y.ends_on, y.status, (select count(*)::int from batches b where b.year_id = y.id) as sections from academic_years y order by y.starts_on desc`)
  }
  year(q: Tx, id: string) {
    return q.one('select id, name, starts_on, ends_on, status from academic_years where id = $1', [id])
  }
  async addYear(q: Tx, schoolId: string, name: string, from: string, to: string, status: string) {
    return (await q.one<{ id: string }>('insert into academic_years (school_id, name, starts_on, ends_on, status) values ($1, $2, $3, $4, $5) returning id', [schoolId, name, from, to, status]))!.id
  }
  /** Everyone whose place is still in the current year, with who leaves at its end. */
  studyingNow(q: Tx) {
    return q.rows<{ student_id: string; name: string; leaves_after: boolean; section: string; last_day: string }>(
      `select e.student_id, trim(c.first_name || ' ' || c.last_name) as name, e.leaves_after, t.name || ' ' || b.name as section, least(y.ends_on, ${TODAY}) as last_day
       from enrolments e join students c on c.id = e.student_id join batches b on b.id = e.batch_id join standards t on t.id = b.standard_id join academic_years y on y.id = b.year_id
       where e.to_date is null and y.status = 'current' order by c.id`)
  }
  /** This year's sections that the next year does not have yet. Sections of a board that stops are left out. */
  sectionsToCopy(q: Tx, yearId: string) {
    return q.rows<{ id: string; name: string; standard_id: string; class_teacher_id: string | null }>(
      `select b.id, b.name, b.standard_id, b.class_teacher_id from batches b join academic_years y on y.id = b.year_id and y.status = 'current' join standards t on t.id = b.standard_id join courses c on c.id = t.course_id
       join academic_years n on n.id = $1 left join academic_years l on l.id = c.last_year_id
       where (l.id is null or n.starts_on <= l.starts_on) and not exists (select 1 from batches x where x.year_id = n.id and x.standard_id = b.standard_id and lower(x.name) = lower(b.name))`, [yearId])
  }
  /** The same teachers go on, except those who no longer work here or teach. */
  copyTeachers(q: Tx, fromId: string, toId: string) {
    return q.rows(
      `update batch_subjects n set teacher_id = o.teacher_id from batch_subjects o where n.batch_id = $2 and o.batch_id = $1 and o.subject_id = n.subject_id
         and exists (select 1 from staff s join staff_roles r on r.staff_id = s.id and r.role = 'teacher' where s.id = o.teacher_id and s.is_active)`, [fromId, toId])
  }
  endYear(q: Tx, id: string, on: string) {
    return q.rows('update academic_years set ends_on = $2 where id = $1', [id, on])
  }
  async makeCurrent(q: Tx, id: string) {
    await q.rows(`update academic_years set status = 'passed' where status = 'current'`)
    await q.rows(`update academic_years set status = 'current' where id = $1`, [id])
  }

  courses(q: Tx) {
    return q.rows(`select c.id, c.name, c.other_names, c.template_key, c.pass_percent, y.name as last_year, y.starts_on as last_year_starts from courses c left join academic_years y on y.id = c.last_year_id order by c.position, c.name`)
  }
  standards(q: Tx) {
    return q.rows('select id, course_id, name, other_names from standards order by position, name')
  }
  subjects(q: Tx) {
    return q.rows('select id, standard_id, name, is_elective, pass_percent, pass_on, grade_only, part_of, theory_max, internal_max from subjects order by position, name')
  }
  part(q: Tx, part: Part, id: string) {
    return q.one(`select * from ${part} where id = $1`, [id])
  }
  rename(q: Tx, part: 'courses' | 'standards', id: string, name: string, otherNames: string) {
    return q.rows(`update ${part} set name = $2, other_names = $3 where id = $1`, [id, name, otherNames])
  }
  /** Running sections drop the subject. A past year still using it blocks the delete, so old records stay whole. */
  async remove(q: Tx, part: Part, id: string) {
    if (part === 'subjects')
      await q.rows(
        `delete from batch_subjects x using batches b, academic_years y where x.subject_id = $1 and b.id = x.batch_id and y.id = b.year_id and y.status <> 'passed'`,
        [id],
      )
    return q.rows(`delete from ${part} where id = $1`, [id])
  }
  updateSubject(q: Tx, id: string, s: Row, position: number) {
    return q.rows('update subjects set name = $2, is_elective = $3, position = $4, pass_percent = $5, pass_on = $6, grade_only = $7, part_of = $8, theory_max = $9, internal_max = $10 where id = $1', [id, s.name, s.elective, position, s.pass, s.passOn, s.gradeOnly, s.partOf, s.theoryMax, s.internalMax])
  }
  setPass(q: Tx, courseId: string, percent: number | null) {
    return q.rows('update courses set pass_percent = $2 where id = $1', [courseId, percent])
  }
  /** With no year, the board runs again. Otherwise no section can be made for a later year. */
  setLastYear(q: Tx, courseId: string, yearId: string | null) {
    return q.rows('update courses set last_year_id = $2 where id = $1', [courseId, yearId])
  }
  async addCourse(q: Tx, schoolId: string, name: string, otherNames: string, key: string | null) {
    return (await q.one<{ id: string }>('insert into courses (school_id, name, other_names, template_key, position) select $1, $2, $3, $4, coalesce(max(position) + 1, 0) from courses returning id', [schoolId, name, otherNames, key]))!.id
  }
  /** The year after which a class's board stops, if any. Held, so that it does not stop while a section is added. */
  boardOf(q: Tx, standardId: string) {
    return q.one('select c.name, y.name as last_year, y.starts_on as last_year_starts from standards t join courses c on c.id = t.course_id left join academic_years y on y.id = c.last_year_id where t.id = $1 for share of c', [standardId])
  }
  async addStandard(q: Tx, schoolId: string, courseId: string, name: string, otherNames: string) {
    return (await q.one<{ id: string }>(
      'insert into standards (school_id, course_id, name, other_names, position) select $1, $2, $3, $4, coalesce(max(position) + 1, 0) from standards where course_id = $2 returning id',
      [schoolId, courseId, name, otherNames],
    ))!.id
  }
  /** Sections that are still running get the new subject too. */
  async addSubject(q: Tx, schoolId: string, standardId: string, s: SubjectInput, position?: number) {
    const { id } = (await q.one<{ id: string }>(
      'insert into subjects (school_id, standard_id, name, is_elective, position, pass_percent, pass_on, grade_only, part_of, theory_max, internal_max) select $1, $2, $3, $4, coalesce($5, max(position) + 1, 0), $6, $7, $8, $9, $10::int, $11::int from subjects where standard_id = $2 returning id',
      [schoolId, standardId, s.name, s.elective, position ?? null, s.pass, s.passOn, s.gradeOnly, s.partOf, s.theoryMax, s.internalMax],
    ))!
    await q.rows(
      `insert into batch_subjects (school_id, batch_id, subject_id) select b.school_id, b.id, $2 from batches b
       join academic_years y on y.id = b.year_id where b.standard_id = $1 and y.status <> 'passed'`,
      [standardId, id],
    )
    return id
  }

  /** With `staffId`, only the sections that person teaches. */
  batches(q: Tx, staffId: string | null) {
    return q.rows(
      `select b.id, b.name, b.standard_id, t.name as standard, t.other_names, c.name as course, ${NAMES('c')} as course_names, b.year_id, y.name as year, y.status, b.class_teacher_id,
              trim(s.first_name || ' ' || s.last_name) as class_teacher,
              (select count(distinct e.student_id)::int from enrolments e where e.batch_id = b.id and (e.to_date is null or e.to_date >= ${TODAY} and exists (select 1 from enrolments n where n.student_id = e.student_id and n.to_date is null))) as students,
              (select count(*)::int from batch_subjects x where x.batch_id = b.id) as subjects,
              (select count(*)::int from batch_subjects x where x.batch_id = b.id and x.teacher_id is null) as without_teacher
       from batches b join standards t on t.id = b.standard_id join courses c on c.id = t.course_id
       join academic_years y on y.id = b.year_id left join staff s on s.id = b.class_teacher_id
       where $1::uuid is null or b.class_teacher_id = $1 or exists (select 1 from batch_subjects x where x.batch_id = b.id and x.teacher_id = $1)
       order by y.starts_on desc, c.position, t.position, b.name`,
      [staffId],
    )
  }
  batchSubjects(q: Tx, batchId: string) {
    return q.rows(
      `select x.subject_id as id, j.name, j.is_elective, x.teacher_id, trim(s.first_name || ' ' || s.last_name) as teacher
       from batch_subjects x join subjects j on j.id = x.subject_id left join staff s on s.id = x.teacher_id
       where x.batch_id = $1 order by j.position, j.name`,
      [batchId],
    )
  }
  async addBatch(q: Tx, schoolId: string, b: Row) {
    const { id } = (await q.one<{ id: string }>(
      'insert into batches (school_id, standard_id, year_id, name, class_teacher_id) values ($1, $2, $3, $4, $5) returning id',
      [schoolId, b.standardId, b.yearId, b.name, b.classTeacherId],
    ))!
    await q.rows('insert into batch_subjects (school_id, batch_id, subject_id) select school_id, $1, id from subjects where standard_id = $2', [id, b.standardId])
    return id
  }
  updateBatch(q: Tx, id: string, name: string, classTeacherId: string | null) {
    return q.rows('update batches set name = $2, class_teacher_id = $3 where id = $1', [id, name, classTeacherId])
  }
  removeBatch(q: Tx, id: string) {
    return q.rows('delete from batches where id = $1', [id])
  }
  setSubjectTeacher(q: Tx, batchId: string, subjectId: string, teacherId: string | null) {
    return q.rows('update batch_subjects set teacher_id = $3 where batch_id = $1 and subject_id = $2 returning subject_id', [batchId, subjectId, teacherId])
  }
  teachers(q: Tx) {
    return q.rows<{ id: string; name: string }>(
      `select s.id, trim(s.first_name || ' ' || s.last_name) as name from staff s join staff_roles r on r.staff_id = s.id and r.role = 'teacher' where s.is_active order by 2`,
    )
  }
  /** Waits for any staff change in progress, so a teacher cannot be switched off at the same moment. */
  async isTeacher(q: Tx, id: string) {
    await q.rows('select id from schools for share')
    return q.one(`select s.id from staff s join staff_roles r on r.staff_id = s.id and r.role = 'teacher' where s.id = $1 and s.is_active`, [id])
  }
}
