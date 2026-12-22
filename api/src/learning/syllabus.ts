import { Body, Controller, Delete, Get, HttpCode, Injectable, Param, Post, Put } from '@nestjs/common'
import { z } from 'zod'
import { audit } from '../audit/audit.service.js'
import { type SchoolCtx, Who } from '../common/context.js'
import { HEADLINE, Db, type Row, type Tx } from '../common/db.js'
import { AppError, notFound } from '../common/errors.js'
import { Needs } from '../common/guard.js'
import { text, Valid } from '../common/validate.js'

const Chapter = z.object({ title: text('a chapter name', 120) })
const Question = z.object({
  body: text('the question', 1000),
  options: z.array(text('every option', 300)).min(2, 'Give at least two options.').max(6, 'Use six options or fewer.'),
  answer: z.int('Choose the right option.').min(0, 'Choose the right option.'),
  marks: z.int('Enter the marks.').min(1, 'Marks must be 1 or more.').max(100, 'Marks must be 100 or less.'),
})
  .refine((x) => x.answer < x.options.length, { message: 'Choose the right option.', path: ['answer'] })
  .refine((x) => new Set(x.options.map((o) => o.toLowerCase())).size === x.options.length, { message: 'Two options are the same.', path: ['options'] })
const Questions = z.object({ questions: z.array(Question).min(1, 'Add at least one question.').max(100, 'Add up to 100 questions at a time.') })
export type QuestionInput = z.infer<typeof Question>

/** Subjects of the classes someone teaches this year. The syllabus belongs to the class, so its sections share it. */
const TAUGHT = `(select x.subject_id from batch_subjects x join batches b on b.id = x.batch_id join academic_years y on y.id = b.year_id and y.status <> 'passed' where x.teacher_id = $1)`

@Injectable()
export class SyllabusRepository {
  /** Null staffId means every subject. */
  subjects(q: Tx, staffId: string | null) {
    return q.rows(
      `select j.id, j.name, t.name as class, ${HEADLINE('c', 't')} as headline, (select count(*)::int from chapters k where k.subject_id = j.id) as chapters,
         (select count(*)::int from questions n join chapters k on k.id = n.chapter_id where k.subject_id = j.id) as questions
       from subjects j join standards t on t.id = j.standard_id join courses c on c.id = t.course_id
       where $1::uuid is null or j.id in ${TAUGHT} order by c.position, t.position, j.position, j.name`,
      [staffId],
    )
  }
  subject(q: Tx, id: string, staffId: string | null) {
    return q.one(
      `select j.id, j.name, t.name as class from subjects j join standards t on t.id = j.standard_id where j.id = $2 and ($1::uuid is null or j.id in ${TAUGHT})`, [staffId, id])
  }
  chapters(q: Tx, subjectId: string) {
    return q.rows(
      `select k.id, k.title, coalesce((select jsonb_agg(jsonb_build_object('id', n.id, 'body', n.body, 'options', n.options, 'answer', n.answer, 'marks', n.marks) order by n.created_at, n.id)
         from questions n where n.chapter_id = k.id), '[]') as questions from chapters k where k.subject_id = $1 order by k.created_at, k.id`,
      [subjectId],
    )
  }
  chapter(q: Tx, id: string) {
    return q.one('select id, subject_id, title from chapters where id = $1', [id])
  }
  async addChapter(q: Tx, schoolId: string, subjectId: string, title: string) {
    return (await q.one<{ id: string }>('insert into chapters (school_id, subject_id, title) values ($1, $2, $3) returning id', [schoolId, subjectId, title]))!.id
  }
  rename(q: Tx, id: string, title: string) {
    return q.rows('update chapters set title = $2 where id = $1', [id, title])
  }
  removeChapter(q: Tx, id: string) {
    return q.rows('delete from chapters where id = $1', [id])
  }
  question(q: Tx, id: string) {
    return q.one('select n.*, k.subject_id from questions n join chapters k on k.id = n.chapter_id where n.id = $1', [id])
  }
  /** Questions of one subject, in the order asked for. */
  questions(q: Tx, subjectId: string, ids: string[]) {
    return q.rows('select n.body, n.options, n.answer, n.marks from questions n join chapters k on k.id = n.chapter_id where k.subject_id = $1 and n.id = any($2) order by array_position($2, n.id)', [subjectId, ids])
  }
  // clock_timestamp keeps pasted questions in the order they were pasted.
  addQuestion(q: Tx, schoolId: string, chapterId: string, x: QuestionInput) {
    return q.rows('insert into questions (school_id, chapter_id, body, options, answer, marks, created_at) values ($1, $2, $3, $4, $5, $6, clock_timestamp())', [schoolId, chapterId, x.body, x.options, x.answer, x.marks])
  }
  updateQuestion(q: Tx, id: string, x: QuestionInput) {
    return q.rows('update questions set body = $2, options = $3, answer = $4, marks = $5 where id = $1', [id, x.body, x.options, x.answer, x.marks])
  }
  removeQuestion(q: Tx, id: string) {
    return q.rows('delete from questions where id = $1', [id])
  }
}

@Injectable()
export class SyllabusService {
  constructor(private db: Db, private repo: SyllabusRepository) {}
  private ownOnly = (ctx: SchoolCtx) => (ctx.access.tests === 'own' ? ctx.staffId : null)

  subjects(ctx: SchoolCtx) {
    return this.db.tx(ctx, (q) => this.repo.subjects(q, this.ownOnly(ctx)))
  }
  get(ctx: SchoolCtx, id: string) {
    return this.db.tx(ctx, async (q) => ({ ...(await this.subject(q, ctx, id)), chapters: await this.repo.chapters(q, id) }))
  }
  async subject(q: Tx, ctx: SchoolCtx, id: string) {
    const s = await this.repo.subject(q, id, this.ownOnly(ctx))
    if (!s) throw notFound('subject')
    return s
  }
  private async chapter(q: Tx, ctx: SchoolCtx, id: string) {
    const c = await this.repo.chapter(q, id)
    if (!c) throw notFound('chapter')
    return { ...c, subject: await this.subject(q, ctx, c.subject_id) } as Row
  }
  addChapter(ctx: SchoolCtx, subjectId: string, title: string) {
    return this.db.tx(ctx, async (q) => {
      const s = await this.subject(q, ctx, subjectId)
      const id = await this.repo.addChapter(q, ctx.schoolId, subjectId, title)
      await audit(q, ctx, 'added', 'chapter', id, null, { class: s.class, subject: s.name, title })
      return { id }
    })
  }
  renameChapter(ctx: SchoolCtx, id: string, title: string) {
    return this.db.tx(ctx, async (q) => {
      const c = await this.chapter(q, ctx, id)
      await this.repo.rename(q, id, title)
      await audit(q, ctx, 'changed', 'chapter', id, { title: c.title }, { title })
    })
  }
  removeChapter(ctx: SchoolCtx, id: string) {
    return this.db.tx(ctx, async (q) => {
      const c = await this.chapter(q, ctx, id)
      try {
        await this.repo.removeChapter(q, id)
      } catch (e) {
        if ((e as { code?: string }).code !== '23503') throw e
        throw new AppError(409, 'IN_USE', 'Remove its questions first.')
      }
      await audit(q, ctx, 'removed', 'chapter', id, { subject: c.subject.name, title: c.title }, null)
    })
  }
  addQuestions(ctx: SchoolCtx, chapterId: string, list: QuestionInput[]) {
    return this.db.tx(ctx, async (q) => {
      const c = await this.chapter(q, ctx, chapterId)
      for (const x of list) await this.repo.addQuestion(q, ctx.schoolId, chapterId, x)
      await audit(q, ctx, 'added', 'questions', chapterId, null, { subject: c.subject.name, chapter: c.title, questions: list.length })
    })
  }
  updateQuestion(ctx: SchoolCtx, id: string, x: QuestionInput) {
    return this.db.tx(ctx, async (q) => {
      const old = await this.repo.question(q, id)
      if (!old) throw notFound('question')
      await this.subject(q, ctx, old.subject_id)
      await this.repo.updateQuestion(q, id, x)
      await audit(q, ctx, 'changed', 'question', id, { body: old.body, answer: old.options[old.answer], marks: old.marks }, { body: x.body, answer: x.options[x.answer], marks: x.marks })
    })
  }
  removeQuestion(ctx: SchoolCtx, id: string) {
    return this.db.tx(ctx, async (q) => {
      const old = await this.repo.question(q, id)
      if (!old) throw notFound('question')
      await this.subject(q, ctx, old.subject_id)
      await this.repo.removeQuestion(q, id)
      await audit(q, ctx, 'removed', 'question', id, { body: old.body }, null)
    })
  }
}

@Controller('syllabus')
export class SyllabusController {
  constructor(private service: SyllabusService) {}
  @Get() @Needs('tests', 'own')
  subjects(@Who() ctx: SchoolCtx) {
    return this.service.subjects(ctx)
  }
  @Get(':subjectId') @Needs('tests', 'own')
  get(@Who() ctx: SchoolCtx, @Param('subjectId') subjectId: string) {
    return this.service.get(ctx, subjectId)
  }
  @Post(':subjectId/chapters') @Needs('tests', 'own')
  addChapter(@Who() ctx: SchoolCtx, @Param('subjectId') subjectId: string, @Body(new Valid(Chapter)) b: z.infer<typeof Chapter>) {
    return this.service.addChapter(ctx, subjectId, b.title)
  }
  @Put('chapters/:id') @HttpCode(204) @Needs('tests', 'own')
  async rename(@Who() ctx: SchoolCtx, @Param('id') id: string, @Body(new Valid(Chapter)) b: z.infer<typeof Chapter>) {
    await this.service.renameChapter(ctx, id, b.title)
  }
  @Delete('chapters/:id') @HttpCode(204) @Needs('tests', 'own')
  async removeChapter(@Who() ctx: SchoolCtx, @Param('id') id: string) {
    await this.service.removeChapter(ctx, id)
  }
  @Post('chapters/:id/questions') @HttpCode(204) @Needs('tests', 'own')
  async addQuestions(@Who() ctx: SchoolCtx, @Param('id') id: string, @Body(new Valid(Questions)) b: z.infer<typeof Questions>) {
    await this.service.addQuestions(ctx, id, b.questions)
  }
  @Put('questions/:id') @HttpCode(204) @Needs('tests', 'own')
  async updateQuestion(@Who() ctx: SchoolCtx, @Param('id') id: string, @Body(new Valid(Question)) b: QuestionInput) {
    await this.service.updateQuestion(ctx, id, b)
  }
  @Delete('questions/:id') @HttpCode(204) @Needs('tests', 'own')
  async removeQuestion(@Who() ctx: SchoolCtx, @Param('id') id: string) {
    await this.service.removeQuestion(ctx, id)
  }
}
