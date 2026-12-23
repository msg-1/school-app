import { Body, Controller, Delete, Get, HttpCode, Injectable, Param, Post, Put } from '@nestjs/common'
import { z } from 'zod'
import { nice } from '../attendance/attendance.service.js'
import { audit } from '../audit/audit.service.js'
import { type SchoolCtx, Who } from '../common/context.js'
import { Db, type Row, TODAY, type Tx } from '../common/db.js'
import { AppError, notFound } from '../common/errors.js'
import { Needs } from '../common/guard.js'
import { date, id, text, Valid } from '../common/validate.js'
import { notify, unnotify } from '../diary/notifications.js'
import { StudentsRepository } from '../students/students.repository.js'
import { SyllabusRepository } from './syllabus.js'

const Change = z.object({ title: text('a name for the test', 100), lastDate: date })
const New = Change.extend({
  subjectId: id,
  batchIds: z.array(id).min(1, 'Choose at least one section.').max(50),
  questionIds: z.array(id).min(1, 'Choose at least one question.').max(100, 'Use 100 questions or fewer.'),
})
const Answer = z.object({ answer: z.int().min(0) })
/** One entry for each question. Null means it was left blank. */
export const Answers = z.object({ answers: z.array(z.int().min(0).max(5).nullable()).max(100) })

type Key = { answer: number; marks: number }
export const scoreOf = (questions: Key[], answers: (number | null)[]) => questions.reduce((n, x, i) => n + (answers[i] === x.answer ? x.marks : 0), 0)

/** Everyone does a normal subject. Only those who chose it do an elective. `e` is the enrolment and `j` the subject. */
export const TAKES = `(not j.is_elective or exists (select 1 from student_electives v where v.enrolment_id = e.id and v.subject_id = j.id))`
/** In the section now, also when already placed in another from a later day, or until the year's last day. */
const HERE = `(e.to_date is null or e.to_date >= ${TODAY} or e.to_date = (select y.ends_on from batches h join academic_years y on y.id = h.year_id where h.id = e.batch_id))`

@Injectable()
export class TestsRepository {
  /** Null staffId means every test. Otherwise only tests in subjects this person teaches to that section. */
  list(q: Tx, staffId: string | null, testId: string | null = null) {
    return q.rows(
      `select s.id, s.title, s.last_date, s.batch_id, s.subject_id, j.name as subject, t.name || ' ' || b.name as section, y.status, s.last_date < ${TODAY} as is_over,
         (select count(*)::int from test_questions n where n.test_id = s.id) as questions, (select coalesce(sum(n.marks), 0)::int from test_questions n where n.test_id = s.id) as marks,
         (select count(*)::int from submissions u where u.test_id = s.id) as submitted,
         (select count(*)::int from (select e.student_id from enrolments e where e.batch_id = b.id and ${HERE} and ${TAKES} union select u.student_id from submissions u where u.test_id = s.id) x) as students
       from tests s join subjects j on j.id = s.subject_id join batches b on b.id = s.batch_id join standards t on t.id = b.standard_id join academic_years y on y.id = b.year_id
       where ($1::uuid is null or exists (select 1 from batch_subjects x where x.batch_id = s.batch_id and x.subject_id = s.subject_id and x.teacher_id = $1)) and ($2::uuid is null or s.id = $2)
       order by s.last_date desc, s.created_at desc limit 300`,
      [staffId, testId],
    )
  }
  /** Section and subject pairs that someone may set a test for. */
  targets(q: Tx, staffId: string | null) {
    return q.rows(
      `select x.batch_id, x.subject_id, t.name || ' ' || b.name as section, t.name as class, j.name as subject from batch_subjects x join batches b on b.id = x.batch_id
       join academic_years y on y.id = b.year_id and y.status = 'current' join standards t on t.id = b.standard_id join courses c on c.id = t.course_id join subjects j on j.id = x.subject_id
       where $1::uuid is null or x.teacher_id = $1 order by c.position, t.position, j.position, b.name`,
      [staffId],
    )
  }
  questions(q: Tx, testId: string) {
    return q.rows<{ position: number; body: string; options: string[]; answer: number; marks: number }>('select position, body, options, answer, marks from test_questions where test_id = $1 order by position', [testId])
  }
  /** Everyone who should take it, and anyone who already did. */
  students(q: Tx, testId: string) {
    return q.rows(
      `select c.id, trim(c.first_name || ' ' || c.last_name) as name, u.answers, u.submitted_at
       from tests s join subjects j on j.id = s.subject_id join students c on c.school_id = s.school_id left join submissions u on u.test_id = s.id and u.student_id = c.id
       where s.id = $1 and (u.student_id is not null or exists (select 1 from enrolments e where e.student_id = c.id and e.batch_id = s.batch_id and ${HERE} and ${TAKES}))
       order by lower(c.first_name), lower(c.last_name), c.id`,
      [testId],
    )
  }
  async add(q: Tx, ctx: SchoolCtx, t: { batchId: string; subjectId: string; title: string; lastDate: string }, questions: Row[]) {
    const { id } = (await q.one<{ id: string }>('insert into tests (school_id, batch_id, subject_id, title, last_date, created_by) values ($1, $2, $3, $4, $5, $6) returning id', [ctx.schoolId, t.batchId, t.subjectId, t.title, t.lastDate, ctx.userId]))!
    for (const [i, x] of questions.entries()) await q.rows('insert into test_questions values ($1, $2, $3, $4, $5, $6, $7)', [ctx.schoolId, id, i, x.body, x.options, x.answer, x.marks])
    return id
  }
  update(q: Tx, id: string, title: string, lastDate: string) {
    return q.rows('update tests set title = $2, last_date = $3 where id = $1', [id, title, lastDate])
  }
  remove(q: Tx, id: string) {
    return q.rows('delete from tests where id = $1', [id])
  }
  setAnswer(q: Tx, id: string, position: number, answer: number) {
    return q.rows('update test_questions set answer = $3 where test_id = $1 and position = $2', [id, position, answer])
  }

  /** Tests of the child's section now, and every test the child handed in. */
  forStudent(q: Tx, studentId: string, testId: string | null = null) {
    return q.rows(
      `select s.id, s.title, s.last_date, j.name as subject, s.last_date < ${TODAY} as is_over, u.answers, u.submitted_at,
         (select count(*)::int from test_questions n where n.test_id = s.id) as questions, (select coalesce(sum(n.marks), 0)::int from test_questions n where n.test_id = s.id) as marks
       from tests s join subjects j on j.id = s.subject_id left join submissions u on u.test_id = s.id and u.student_id = $1
       where ($2::uuid is null or s.id = $2) and (u.student_id is not null or exists (select 1 from enrolments e where e.student_id = $1 and e.batch_id = s.batch_id and ${HERE} and ${TAKES}))
       order by s.last_date desc, s.created_at desc limit 200`,
      [studentId, testId],
    )
  }
  /** True when saved. The key on test and student means a second try, even at the same moment, changes nothing. */
  async submit(q: Tx, schoolId: string, testId: string, studentId: string, answers: (number | null)[], userId: string) {
    return !!(await q.one('insert into submissions (school_id, test_id, student_id, answers, submitted_by) values ($1, $2, $3, $4, $5) on conflict do nothing returning test_id', [schoolId, testId, studentId, answers, userId]))
  }
}

@Injectable()
export class TestsService {
  constructor(private db: Db, private repo: TestsRepository, private syllabus: SyllabusRepository, private students: StudentsRepository) {}
  private ownOnly = (ctx: SchoolCtx) => (ctx.access.tests === 'own' ? ctx.staffId : null)

  list(ctx: SchoolCtx) {
    return this.db.tx(ctx, async (q) => ({ tests: await this.repo.list(q, this.ownOnly(ctx)), targets: await this.repo.targets(q, this.ownOnly(ctx)) }))
  }
  get(ctx: SchoolCtx, id: string) {
    return this.db.tx(ctx, async (q) => {
      const t = await this.find(q, ctx, id)
      const questions = await this.repo.questions(q, id)
      const students = (await this.repo.students(q, id)).map((s) => ({ ...s, score: s.answers && scoreOf(questions, s.answers) }) as Row)
      const done = students.filter((s) => s.answers)
      return { ...t, questions, students, average: done.length ? Math.round((done.reduce((n, s) => n + s.score, 0) / done.length) * 10) / 10 : null }
    })
  }
  private async find(q: Tx, ctx: SchoolCtx, id: string) {
    const [t] = await this.repo.list(q, this.ownOnly(ctx), id)
    if (!t) throw notFound('test')
    return t
  }
  private async notPast(q: Tx, lastDate: string) {
    if (lastDate < (await this.students.today(q))) throw new AppError(400, 'INVALID_INPUT', 'Choose today or a later day.', { lastDate: 'This day is over.' })
  }
  /** Gives the same test to each section, and tells the parents and students. */
  add(ctx: SchoolCtx, b: z.infer<typeof New>) {
    return this.db.tx(ctx, async (q) => {
      await this.notPast(q, b.lastDate)
      const targets = (await this.repo.targets(q, this.ownOnly(ctx))).filter((t) => t.subject_id === b.subjectId && b.batchIds.includes(t.batch_id))
      if (targets.length !== new Set(b.batchIds).size) throw new AppError(403, 'NOT_ALLOWED', 'Choose sections where you teach this subject.')
      const questions = await this.syllabus.questions(q, b.subjectId, b.questionIds)
      if (questions.length !== b.questionIds.length) throw new AppError(409, 'LIST_CHANGED', 'The question bank has changed. Refresh the page.')
      const ids: string[] = []
      for (const t of targets) {
        const testId = await this.repo.add(q, ctx, { batchId: t.batch_id, subjectId: b.subjectId, title: b.title, lastDate: b.lastDate }, questions)
        ids.push(testId)
        await audit(q, ctx, 'gave', 'test', testId, null, { title: b.title, section: t.section, subject: t.subject, questions: questions.length, lastDate: b.lastDate })
        await this.tell(q, ctx, testId, t.subject, b)
      }
      return { ids }
    })
  }
  /** Everyone who still has to take it. After a change, the new words take the place of the old ones. */
  private async tell(q: Tx, ctx: SchoolCtx, testId: string, subject: string, b: { title: string; lastDate: string }) {
    const students = (await this.repo.students(q, testId)).filter((s) => !s.answers)
    await unnotify(q, 'test', students.map((s) => `${testId}/${s.id}`))
    for (const [studentId, parents] of Map.groupBy(await this.students.familyOf(q, students.map((s) => s.id)), (p) => p.student_id))
      await notify(q, ctx.schoolId, parents.map((p) => p.user_id), 'test', `${testId}/${studentId}`, `New ${subject} test for ${students.find((s) => s.id === studentId)!.name}: ${b.title}. Last day ${nice(b.lastDate)}.`, `/my/tests?child=${studentId}`)
  }
  update(ctx: SchoolCtx, id: string, b: z.infer<typeof Change>) {
    return this.db.tx(ctx, async (q) => {
      const t = await this.find(q, ctx, id)
      if (b.lastDate !== t.last_date) {
        await this.notPast(q, b.lastDate)
        // Parents can already see the right answers of a test that is over.
        if (t.is_over) throw new AppError(409, 'TEST_OVER', 'This test is over and its answers are shown, so it cannot be opened again. Give a new one.')
      }
      await this.repo.update(q, id, b.title, b.lastDate)
      if (!t.is_over && (b.lastDate !== t.last_date || b.title !== t.title)) await this.tell(q, ctx, id, t.subject, b)
      await audit(q, ctx, 'changed', 'test', id, { title: t.title, lastDate: t.last_date }, b)
    })
  }
  remove(ctx: SchoolCtx, id: string) {
    return this.db.tx(ctx, async (q) => {
      const t = await this.find(q, ctx, id)
      const students = await this.repo.students(q, id)
      try {
        await this.repo.remove(q, id)
      } catch (e) {
        if ((e as { code?: string }).code !== '23503') throw e
        throw new AppError(409, 'IN_USE', 'Students have already taken this test, so it cannot be removed.')
      }
      await unnotify(q, 'test', students.map((s) => `${id}/${s.id}`))
      await audit(q, ctx, 'removed', 'test', id, { title: t.title, section: t.section }, null)
    })
  }
  /** Corrects a wrong answer key. Every score follows at once. */
  correct(ctx: SchoolCtx, id: string, position: number, answer: number) {
    return this.db.tx(ctx, async (q) => {
      const t = await this.find(q, ctx, id)
      const x = (await this.repo.questions(q, id)).find((n) => n.position === position)
      if (!x || answer >= x.options.length) throw notFound('question')
      await this.repo.setAnswer(q, id, position, answer)
      await audit(q, ctx, 'corrected the answer in', 'test', id, { title: t.title, question: x.body, answer: x.options[x.answer] }, { answer: x.options[answer] })
    })
  }

  /** For a parent or student. The right answers are left out until the last day is over. */
  async childTests(q: Tx, studentId: string) {
    const list = await this.repo.forStudent(q, studentId)
    return Promise.all(list.map(async ({ answers, ...t }) => ({ ...t, score: answers && scoreOf(await this.repo.questions(q, t.id), answers) })))
  }
  async childTest(q: Tx, studentId: string, testId: string): Promise<Row> {
    const t = (await this.repo.forStudent(q, studentId, testId))[0]
    if (!t) throw notFound('test')
    const questions = await this.repo.questions(q, testId)
    return { ...t, score: t.answers && scoreOf(questions, t.answers), questions: questions.map(({ answer, ...x }) => (t.is_over ? { ...x, answer } : x)) }
  }
  async submit(q: Tx, schoolId: string, studentId: string, testId: string, answers: (number | null)[], userId: string) {
    const t = await this.childTest(q, studentId, testId)
    if (t.answers) throw new AppError(409, 'ALREADY_DONE', 'This test was already handed in.')
    if (t.is_over) throw new AppError(409, 'TEST_OVER', 'The last day for this test is over.')
    if (answers.length !== t.questions.length || answers.some((a, i) => a !== null && a >= t.questions[i]!.options.length)) throw new AppError(409, 'LIST_CHANGED', 'This test has changed. Refresh the page.')
    if (!(await this.repo.submit(q, schoolId, testId, studentId, answers, userId))) throw new AppError(409, 'ALREADY_DONE', 'This test was already handed in.')
  }
}

@Controller('tests')
export class TestsController {
  constructor(private service: TestsService) {}
  @Get() @Needs('tests', 'own')
  list(@Who() ctx: SchoolCtx) {
    return this.service.list(ctx)
  }
  @Post() @Needs('tests', 'own')
  add(@Who() ctx: SchoolCtx, @Body(new Valid(New)) b: z.infer<typeof New>) {
    return this.service.add(ctx, b)
  }
  @Get(':id') @Needs('tests', 'own')
  get(@Who() ctx: SchoolCtx, @Param('id') testId: string) {
    return this.service.get(ctx, testId)
  }
  @Put(':id') @HttpCode(204) @Needs('tests', 'own')
  async update(@Who() ctx: SchoolCtx, @Param('id') testId: string, @Body(new Valid(Change)) b: z.infer<typeof Change>) {
    await this.service.update(ctx, testId, b)
  }
  @Delete(':id') @HttpCode(204) @Needs('tests', 'own')
  async remove(@Who() ctx: SchoolCtx, @Param('id') testId: string) {
    await this.service.remove(ctx, testId)
  }
  @Put(':id/answers/:position') @HttpCode(204) @Needs('tests', 'own')
  async correct(@Who() ctx: SchoolCtx, @Param('id') testId: string, @Param('position') position: string, @Body(new Valid(Answer)) b: z.infer<typeof Answer>) {
    await this.service.correct(ctx, testId, Number(position), b.answer)
  }
}
