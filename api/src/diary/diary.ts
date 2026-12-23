import { Body, Controller, Get, HttpCode, Injectable, Param, Post, Query, Req, Res } from '@nestjs/common'
import type { Request, Response } from 'express'
import { z } from 'zod'
import { audit } from '../audit/audit.service.js'
import { type SchoolCtx, Who } from '../common/context.js'
import { Db, TODAY, type Tx } from '../common/db.js'
import { AppError, notFound } from '../common/errors.js'
import { Needs } from '../common/guard.js'
import { type Access, accessFor, type Area, type Override, type Role } from '../common/permissions.js'
import { id, text, Valid } from '../common/validate.js'
import { FAMILY, SITS, StudentsRepository, taughtBy } from '../students/students.repository.js'
import { addFile, attach, type Doc, MAX_FILES, readFile, sendFile } from './files.js'
import { notify, notifyFamilies, type Reader } from './notifications.js'

export const Message = z.object({ body: text('a message', 2000) })
const Send = z.object({ body: z.string().trim().max(2000, 'Keep a message under 2000 characters.'), files: z.array(id).max(MAX_FILES, `Send up to ${MAX_FILES} documents at a time.`).default([]), batchId: id.nullish(), studentId: id.nullish(), forStudent: z.boolean().default(false) }).refine((m) => !(m.batchId && m.studentId) && !(m.forStudent && !m.studentId)).refine((m) => m.body || m.files.length, { message: 'Write a message or add a document.', path: ['body'] })
const Share = z.object({ on: z.boolean() })
const Name = z.object({ name: z.string().max(300).default('') })
const Place = z.object({ batch: id.optional(), student: id.optional() })
const Thread = Place.extend({ before: z.string().regex(/^\d{1,18}$/).optional() })

/** What a teacher who is not the class teacher may read about one student: what the student sees too, what was shared with them, and their own notes. */
const OPEN = (user: string) => `(${user}::uuid is null or m.student_id is null or m.from_student or m.for_student or m.for_teachers or m.sender_id = ${user})`

const ofStudent = (asStudent: boolean) => `((m.student_id = $1${asStudent ? ' and m.for_student' : ''}) or (m.student_id is null and m.batch_id is null) or exists (
  select 1 from enrolments e where e.student_id = $1 and e.batch_id = m.batch_id
    and (m.created_at at time zone 'Asia/Kolkata')::date between e.from_date and coalesce(e.to_date, 'infinity')))`
const OF_BATCH = 'm.batch_id = $1'
const OF_SCHOOL = '$1::uuid is null and m.batch_id is null and m.student_id is null'

@Injectable()
export class DiaryRepository {
  /** A document of a message that `where` lets this person read. The same rule as for the message itself. */
  private file(q: Tx, where: string, target: string | null, fileId: string, subjectTeacher: string | null = null) {
    return q.one<Doc>(`select f.name, f.type, f.data from diary_files f join diary_messages m on m.id = f.message_id where ${where} and f.id = $2 and ${OPEN('$3')}`, [target, fileId, subjectTeacher])
  }
  studentFile(q: Tx, studentId: string, fileId: string, asStudent = false, subjectTeacher: string | null = null) {
    return this.file(q, ofStudent(asStudent), studentId, fileId, subjectTeacher)
  }
  batchFile(q: Tx, batchId: string, fileId: string) {
    return this.file(q, OF_BATCH, batchId, fileId)
  }
  schoolFile(q: Tx, fileId: string) {
    return this.file(q, OF_SCHOOL, null, fileId)
  }
  /** Everything a student's family sees: school notes, notes to their section while they were in it, and their own. The student does not see what is between the parent and the school. */
  studentThread(q: Tx, studentId: string, before: string | null, asStudent = false, subjectTeacher: string | null = null) {
    return this.messages(q, ofStudent(asStudent), studentId, before, subjectTeacher)
  }
  batchThread(q: Tx, batchId: string, before: string | null) {
    return this.messages(q, OF_BATCH, batchId, before)
  }
  schoolThread(q: Tx, before: string | null) {
    return this.messages(q, OF_SCHOOL, null, before)
  }
  private messages(q: Tx, where: string, target: string | null, before: string | null, subjectTeacher: string | null = null) {
    return q.rows(
      `select m.id, m.body, m.created_at, m.from_parent, m.from_student, m.for_student, m.for_teachers, coalesce((select jsonb_agg(jsonb_build_object('id', f.id, 'name', f.name, 'size', f.size) order by f.created_at) from diary_files f where f.message_id = m.id), '[]') as files, case when m.student_id is not null then 'student' when m.batch_id is not null then 'section' else 'school' end as audience,
         case when m.from_parent then 'Parent' when m.from_student then 'Student' else coalesce(trim(s.first_name || ' ' || s.last_name), 'School') end as sender
       from diary_messages m left join staff s on s.user_id = m.sender_id and s.school_id = m.school_id
       where ${where} and ($2::bigint is null or m.id < $2) and ${OPEN('$3')} order by m.id desc limit 50`,
      [target, before, subjectTeacher],
    )
  }
  /** Latest message of each student conversation that this person may read, newest first. */
  conversations(q: Tx, staffId: string | null, userId: string) {
    return q.rows(
      `select * from (select distinct on (m.student_id) m.student_id as id, m.id as message_id, trim(c.first_name || ' ' || c.last_name) as name, t.name || ' ' || b.name as section, m.body, m.from_parent, m.from_student, m.created_at
         from diary_messages m join students c on c.id = m.student_id ${SITS}
         left join batches b on b.id = e.batch_id left join standards t on t.id = b.standard_id
         where $1::uuid is null or b.class_teacher_id = $1 or (e.batch_id in ${taughtBy('$1')} and ${OPEN('$2')}) order by m.student_id, m.id desc) x order by message_id desc limit 100`,
      [staffId, userId],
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
  async isClassTeacher(q: Tx, staffId: string, studentId: string) {
    return !!(await q.one(`select 1 from students c ${SITS} join batches b on b.id = e.batch_id where c.id = $1 and b.class_teacher_id = $2`, [studentId, staffId]))
  }
  parentMessage(q: Tx, id: string) {
    return q.one<{ student_id: string; for_teachers: boolean }>('select student_id, for_teachers from diary_messages where id = $1 and student_id is not null and not from_student and not for_student', [id])
  }
  share(q: Tx, id: string, on: boolean) {
    return q.rows('update diary_messages set for_teachers = $2 where id = $1', [id, on])
  }
  /** The other teachers of the section a student sits in today. */
  async subjectTeachers(q: Tx, studentId: string, but: string) {
    return (await q.rows<{ user_id: string }>(`select distinct s.user_id from students c ${SITS} join batch_subjects x on x.batch_id = e.batch_id join staff s on s.id = x.teacher_id and s.is_active where c.id = $1 and s.user_id <> $2`, [studentId, but])).map((r) => r.user_id)
  }
  /** Parents and students of everyone studying now, or of one section. */
  families(q: Tx, batchId: string | null) {
    return q.rows<Reader>(
      `select distinct on (f.user_id) f.user_id, c.id as student_id from ${FAMILY} f join students c on c.id = f.student_id and c.exited_on is null
       ${SITS} where $1::uuid is null or (e.batch_id = $1 and e.from_date <= ${TODAY})`,
      [batchId],
    )
  }
  /** The class teacher, or the head when there is none or when the teacher cannot open that part. */
  async officeFor(q: Tx, studentId: string, area: Area) {
    const [teacher] = await q.rows<{ user_id: string; roles: Role[]; full: boolean; areas: Partial<Access> }>(
      `select s.user_id, array(select r.role from staff_roles r where r.staff_id = s.id) as roles, s.id in (select staff_id from acting_heads) as full,
         coalesce((select a.areas from staff_access a where a.staff_id = s.id and not a.is_full and a.starts_at <= now() and coalesce(a.ends_at, 'infinity') > now()), '{}') as areas
       from students c ${SITS} join batches b on b.id = e.batch_id join staff s on s.id = b.class_teacher_id and s.is_active where c.id = $1`, [studentId])
    if (teacher && (teacher.full || accessFor(teacher.roles, await q.rows<Override>('select role, area, access from role_permissions'), null, teacher.areas)[area] !== 'none')) return [teacher.user_id]
    return (await q.rows<{ user_id: string }>('select user_id from acting_heads')).map((r) => r.user_id)
  }
}

@Injectable()
export class DiaryService {
  constructor(private db: Db, private repo: DiaryRepository, private students: StudentsRepository) {}
  private ownOnly = (ctx: SchoolCtx) => (ctx.access.diary === 'own' ? ctx.staffId : null)

  overview(ctx: SchoolCtx) {
    return this.db.tx(ctx, async (q) => ({ conversations: await this.repo.conversations(q, this.ownOnly(ctx), ctx.userId), sections: await this.repo.sections(q, this.ownOnly(ctx)) }))
  }
  thread(ctx: SchoolCtx, t: z.infer<typeof Thread>) {
    return this.db.tx(ctx, async (q) => {
      const before = t.before ?? null
      if (t.student) {
        const { name } = await this.student(q, ctx, t.student)
        const canShare = await this.mayShare(q, ctx, t.student)
        const limited = !canShare && ctx.access.diary === 'own'
        return { title: name, limited, canShare, messages: await this.repo.studentThread(q, t.student, before, false, limited ? ctx.userId : null) }
      }
      if (t.batch) return { title: (await this.section(q, ctx, t.batch)).section, messages: await this.repo.batchThread(q, t.batch, before) }
      return { title: 'Whole school', messages: await this.repo.schoolThread(q, before) }
    })
  }
  send(ctx: SchoolCtx, m: z.infer<typeof Send>) {
    return this.db.tx(ctx, async (q) => {
      let to: Reader[]
      let title: string
      if (m.studentId) {
        const s = await this.student(q, ctx, m.studentId)
        if (s.exited_on) throw new AppError(409, 'HAS_LEFT', `${s.name} has left the school.`)
        to = (m.forStudent ? await this.students.familyOf(q, [m.studentId]) : await this.students.parentsOf(q, [m.studentId])) as Reader[]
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
      const names = m.files.length ? await attach(q, messageId, m.files, ctx.userId) : []
      await notifyFamilies(q, ctx.schoolId, to, 'diary', messageId, `${title}: ${m.body || names.join(', ')}`, '/my/diary')
      return { id: messageId, sentTo: to.length }
    })
  }
  addFile(ctx: SchoolCtx, name: string, data: Buffer) {
    return this.db.tx(ctx, (q) => addFile(q, ctx.schoolId, ctx.userId, name, data))
  }
  /** Asked for from a conversation, so whoever may open that conversation may open its documents. */
  file(ctx: SchoolCtx, fileId: string, at: z.infer<typeof Place>) {
    return this.db.tx(ctx, async (q) => {
      if (at.student) {
        await this.student(q, ctx, at.student)
        const limited = ctx.access.diary === 'own' && !(await this.mayShare(q, ctx, at.student))
        return this.repo.studentFile(q, at.student, fileId, false, limited ? ctx.userId : null)
      }
      if (at.batch) {
        await this.section(q, ctx, at.batch)
        return this.repo.batchFile(q, at.batch, fileId)
      }
      return this.repo.schoolFile(q, fileId)
    })
  }
  /** The office, and the class teacher. Their role may only let them look at the diary of others. */
  private async mayShare(q: Tx, ctx: SchoolCtx, studentId: string) {
    return ctx.access.diary === 'edit' || ((ctx.access.diary === 'own' || ctx.owns.includes('diary')) && this.repo.isClassTeacher(q, ctx.staffId!, studentId))
  }
  /** Shows one message between the parent and the school to the other teachers of the section, or hides it from them again. */
  share(ctx: SchoolCtx, id: string, on: boolean) {
    return this.db.tx(ctx, async (q) => {
      const m = await this.repo.parentMessage(q, id)
      if (!m) throw notFound('message')
      const s = await this.student(q, ctx, m.student_id)
      if (!(await this.mayShare(q, ctx, m.student_id))) throw new AppError(403, 'NOT_ALLOWED', 'Only the class teacher or the office can share this message.')
      if (m.for_teachers === on) return
      await this.repo.share(q, id, on)
      await audit(q, ctx, on ? 'shared with teachers' : 'stopped sharing', 'diary message', id, null, { student: s.name })
      if (on) await notify(q, ctx.schoolId, await this.repo.subjectTeachers(q, m.student_id, ctx.userId), 'diary', id, `A message about ${s.name} was shared with you.`, `/diary?student=${m.student_id}`)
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
  /** The document alone is the body, so it needs no packing into a form. */
  @Post('files') @Needs('diary', 'own')
  async addFile(@Who() ctx: SchoolCtx, @Query(new Valid(Name)) n: z.infer<typeof Name>, @Req() req: Request) {
    return this.service.addFile(ctx, n.name, await readFile(req))
  }
  @Get('files/:id') @Needs('diary', 'own')
  async file(@Who() ctx: SchoolCtx, @Param('id') id: string, @Query(new Valid(Place)) at: z.infer<typeof Place>, @Res() res: Response) {
    sendFile(res, await this.service.file(ctx, id, at))
  }
  @Post(':id/share') @HttpCode(204) @Needs('diary', 'own')
  share(@Who() ctx: SchoolCtx, @Param('id') id: string, @Body(new Valid(Share)) b: z.infer<typeof Share>) {
    if (!/^\d{1,18}$/.test(id)) throw notFound('message')
    return this.service.share(ctx, id, b.on)
  }
}
