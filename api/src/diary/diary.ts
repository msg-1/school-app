import { Body, Controller, Get, Injectable, Post, Query } from '@nestjs/common'
import { z } from 'zod'
import { type SchoolCtx, Who } from '../common/context.js'
import { Db, type Tx } from '../common/db.js'
import { AppError, notFound } from '../common/errors.js'
import { Needs } from '../common/guard.js'
import { type Access, accessFor, type Area, type Override, type Role } from '../common/permissions.js'
import { id, text, Valid } from '../common/validate.js'
import { FAMILY, StudentsRepository, taughtBy } from '../students/students.repository.js'
import { notify } from './notifications.js'

export const Message = z.object({ body: text('a message', 2000) })
const Send = Message.extend({ batchId: id.nullish(), studentId: id.nullish(), forStudent: z.boolean().default(false) }).refine((m) => !(m.batchId && m.studentId) && !(m.forStudent && !m.studentId))
const Thread = z.object({ batch: id.optional(), student: id.optional(), before: z.string().regex(/^\d{1,18}$/).optional() })

@Injectable()
export class DiaryRepository {
  /** Everything a student's family sees: school notes, notes to their section while they were in it, and their own. The student does not see what is between the parent and the school. */
  studentThread(q: Tx, studentId: string, before: string | null, asStudent = false) {
    return this.messages(
      q,
      `((m.student_id = $1${asStudent ? ' and m.for_student' : ''}) or (m.student_id is null and m.batch_id is null) or exists (
         select 1 from enrolments e where e.student_id = $1 and e.batch_id = m.batch_id
           and (m.created_at at time zone 'Asia/Kolkata')::date between e.from_date and coalesce(e.to_date, 'infinity')))`,
      studentId, before,
    )
  }
  batchThread(q: Tx, batchId: string, before: string | null) {
    return this.messages(q, 'm.batch_id = $1', batchId, before)
  }
  schoolThread(q: Tx, before: string | null) {
    return this.messages(q, '$1::uuid is null and m.batch_id is null and m.student_id is null', null, before)
  }
  private messages(q: Tx, where: string, target: string | null, before: string | null) {
    return q.rows(
      `select m.id, m.body, m.created_at, m.from_parent, m.from_student, m.for_student, case when m.student_id is not null then 'student' when m.batch_id is not null then 'section' else 'school' end as audience,
         case when m.from_parent then 'Parent' when m.from_student then 'Student' else coalesce(trim(s.first_name || ' ' || s.last_name), 'School') end as sender
       from diary_messages m left join staff s on s.user_id = m.sender_id and s.school_id = m.school_id
       where ${where} and ($2::bigint is null or m.id < $2) order by m.id desc limit 50`,
      [target, before],
    )
  }
  /** Latest message of each student conversation, newest first. */
  conversations(q: Tx, staffId: string | null) {
    return q.rows(
      `select * from (select distinct on (m.student_id) m.student_id as id, m.id as message_id, trim(c.first_name || ' ' || c.last_name) as name, t.name || ' ' || b.name as section, m.body, m.from_parent, m.from_student, m.created_at
         from diary_messages m join students c on c.id = m.student_id left join enrolments e on e.student_id = c.id and e.to_date is null
         left join batches b on b.id = e.batch_id left join standards t on t.id = b.standard_id
         where $1::uuid is null or e.batch_id in ${taughtBy('$1')} order by m.student_id, m.id desc) x order by message_id desc limit 100`,
      [staffId],
    )
  }
  sections(q: Tx, staffId: string | null) {
    return q.rows(
      `select b.id, t.name || ' ' || b.name as section from batches b join standards t on t.id = b.standard_id join courses c on c.id = t.course_id join academic_years y on y.id = b.year_id and y.status = 'current'
       where $1::uuid is null or b.id in ${taughtBy('$1')} order by c.position, t.position, b.name`,
      [staffId],
    )
  }
  async add(q: Tx, schoolId: string, m: { batchId?: string | null; studentId?: string | null; body: string; forStudent?: boolean }, senderId: string, from: 'school' | 'parent' | 'student') {
    return (await q.one<{ id: string }>('insert into diary_messages (school_id, batch_id, student_id, sender_id, from_parent, from_student, for_student, body) values ($1, $2, $3, $4, $5, $6, $7, $8) returning id', [schoolId, m.batchId ?? null, m.studentId ?? null, senderId, from === 'parent', from === 'student', !!m.forStudent, m.body]))!.id
  }
  /** Parents and students of everyone studying now, or of one section. */
  async families(q: Tx, batchId: string | null) {
    return (await q.rows<{ user_id: string }>(
      `select distinct f.user_id from ${FAMILY} f join students c on c.id = f.student_id and c.exited_on is null
       left join enrolments e on e.student_id = c.id and e.to_date is null where $1::uuid is null or e.batch_id = $1`,
      [batchId],
    )).map((r) => r.user_id)
  }
  /** The class teacher, or the head when there is none or when the teacher cannot open that part. */
  async officeFor(q: Tx, studentId: string, area: Area) {
    const [teacher] = await q.rows<{ user_id: string; roles: Role[]; full: boolean; areas: Partial<Access> }>(
      `select s.user_id, array(select r.role from staff_roles r where r.staff_id = s.id) as roles, s.id in (select staff_id from acting_heads) as full,
         coalesce((select a.areas from staff_access a where a.staff_id = s.id and not a.is_full and a.starts_at <= now() and coalesce(a.ends_at, 'infinity') > now()), '{}') as areas
       from enrolments e join batches b on b.id = e.batch_id join staff s on s.id = b.class_teacher_id and s.is_active where e.student_id = $1 and e.to_date is null`, [studentId])
    if (teacher && (teacher.full || accessFor(teacher.roles, await q.rows<Override>('select role, area, access from role_permissions'), null, teacher.areas)[area] !== 'none')) return [teacher.user_id]
    return (await q.rows<{ user_id: string }>('select user_id from acting_heads')).map((r) => r.user_id)
  }
}

@Injectable()
export class DiaryService {
  constructor(private db: Db, private repo: DiaryRepository, private students: StudentsRepository) {}
  private ownOnly = (ctx: SchoolCtx) => (ctx.access.diary === 'own' ? ctx.staffId : null)

  overview(ctx: SchoolCtx) {
    return this.db.tx(ctx, async (q) => ({ conversations: await this.repo.conversations(q, this.ownOnly(ctx)), sections: await this.repo.sections(q, this.ownOnly(ctx)) }))
  }
  thread(ctx: SchoolCtx, t: z.infer<typeof Thread>) {
    return this.db.tx(ctx, async (q) => {
      const before = t.before ?? null
      if (t.student) return { title: (await this.student(q, ctx, t.student)).name, messages: await this.repo.studentThread(q, t.student, before) }
      if (t.batch) return { title: (await this.section(q, ctx, t.batch)).section, messages: await this.repo.batchThread(q, t.batch, before) }
      return { title: 'Whole school', messages: await this.repo.schoolThread(q, before) }
    })
  }
  send(ctx: SchoolCtx, m: z.infer<typeof Send>) {
    return this.db.tx(ctx, async (q) => {
      let to: string[]
      let title: string
      if (m.studentId) {
        const s = await this.student(q, ctx, m.studentId)
        if (s.exited_on) throw new AppError(409, 'HAS_LEFT', `${s.name} has left the school.`)
        to = (m.forStudent ? await this.students.familyOf(q, [m.studentId]) : await this.students.parentsOf(q, [m.studentId])).map((p) => p.user_id)
        title = `Note about ${s.name}`
      } else if (m.batchId) {
        title = `Note to ${(await this.section(q, ctx, m.batchId)).section}`
        to = await this.repo.families(q, m.batchId)
      } else {
        if (ctx.access.diary !== 'edit') throw new AppError(403, 'NOT_ALLOWED', 'Only the office can write to the whole school.')
        title = 'Note from the school'
        to = await this.repo.families(q, null)
      }
      // The message itself is the record: it can never be edited or deleted, so it needs no audit entry.
      const messageId = await this.repo.add(q, ctx.schoolId, m, ctx.userId, 'school')
      await notify(q, ctx.schoolId, to, 'diary', messageId, `${title}: ${m.body}`, m.studentId ? `/my/diary?child=${m.studentId}` : '/my/diary')
      return { id: messageId, sentTo: to.length }
    })
  }
  private async student(q: Tx, ctx: SchoolCtx, studentId: string) {
    const s = await this.students.find(q, studentId, this.ownOnly(ctx))
    if (!s) throw notFound('student')
    return s
  }
  private async section(q: Tx, ctx: SchoolCtx, batchId: string) {
    const b = (await this.repo.sections(q, this.ownOnly(ctx))).find((x) => x.id === batchId)
    if (!b) throw notFound('section')
    return b
  }
}

@Controller('diary')
export class DiaryController {
  constructor(private service: DiaryService) {}
  @Get() @Needs('diary', 'own')
  overview(@Who() ctx: SchoolCtx) {
    return this.service.overview(ctx)
  }
  @Get('thread') @Needs('diary', 'own')
  thread(@Who() ctx: SchoolCtx, @Query(new Valid(Thread)) t: z.infer<typeof Thread>) {
    return this.service.thread(ctx, t)
  }
  @Post() @Needs('diary', 'own')
  send(@Who() ctx: SchoolCtx, @Body(new Valid(Send)) m: z.infer<typeof Send>) {
    return this.service.send(ctx, m)
  }
}
