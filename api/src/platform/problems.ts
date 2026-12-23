import { Body, Controller, Get, HttpCode, Injectable, Param, Post, Put } from '@nestjs/common'
import { z } from 'zod'
import { audit } from '../audit/audit.service.js'
import { type AppRequest, type Ctx, type SchoolCtx, Who } from '../common/context.js'
import { Db, enter, type Tx } from '../common/db.js'
import { AppError, notFound } from '../common/errors.js'
import { LoggedIn, PlatformOwner } from '../common/guard.js'
import { optionalText, text, Valid } from '../common/validate.js'
import { notify } from '../diary/notifications.js'

const page = z.string().trim().max(200)
const Screen = z.object({ page, what: z.string().trim().min(1).max(2000), detail: z.string().max(4000).default('') })
const Report = z.object({ page, message: text('what is wrong', 1000) })
const Fixed = z.object({ answer: optionalText(160) })

/** Error texts can quote what someone typed. Only the kind of error is kept: no quoted values, long numbers or IDs. This also keeps the same failure together. */
export const plain = (s: string) =>
  s.split('\n')[0]!.replace(/: ".*"/g, ': …').replace(/, ".*"( is not valid JSON)/, ', …$1').replace(/[0-9a-f]{8}-[0-9a-f-]{27}/gi, '…').replace(/\S+@\S+/g, '…').replace(/\d{5,}/g, '…').slice(0, 300)
/** Where it happened in our own code, without the message. */
const trace = (stack: string) =>
  stack.split('\n').filter((l) => /^\s*at |@http|@file/.test(l) && !l.includes('node_modules') && !l.includes('node:')).slice(0, 6).map((l) => l.trim().replace(/[^\s(]*\/(api|assets)\//, '$1/')).join('\n')

@Injectable()
export class ProblemsService {
  constructor(private db: Db) {}
  private scope = { schoolId: null, isPlatformOwner: true }

  /** Called for every request that failed on our side. It never makes the answer wait, and never fails itself. */
  failed(req: AppRequest, error: unknown) {
    const e = error as Error | undefined
    const place = `${req.method} ${String(req.route?.path ?? 'before the page was found').replace(/^\/api/, '')}`
    void this.db.tx(null, (q) => this.note(q, 'server', place, plain(`${e?.name ?? 'Error'}: ${e?.message ?? 'unknown'}`), trace(e?.stack ?? ''), req))
      .catch((x) => console.error(JSON.stringify({ requestId: req.requestId, error: `This problem could not be recorded: ${plain(String(x))}` })))
  }
  /** A page that stopped working in someone's browser. */
  screen(ctx: Ctx, b: z.infer<typeof Screen>) {
    return this.db.tx(null, (q) => this.note(q, 'screen', plain(b.page), plain(b.what), trace(b.detail), { ctx, requestId: ctx.requestId }))
  }
  /** Something the app cannot notice, such as a wrong total. From staff; a parent asks the school. */
  async report(ctx: Ctx, b: z.infer<typeof Report>) {
    if (ctx.mustChangePassword) throw new AppError(403, 'CHANGE_PASSWORD', 'Set your own password to continue.')
    if (!ctx.schoolId || !ctx.staffId) throw new AppError(403, 'NOT_ALLOWED', 'Tell your school office. They can send it to us.')
    await this.db.tx(ctx, async (q) => {
      if (!(await this.note(q, 'report', b.page, b.message, '', { ctx, requestId: ctx.requestId }))) throw new AppError(429, 'TOO_MANY', 'You have sent several today. Try again tomorrow.')
      await audit(q, ctx as SchoolCtx, 'reported', 'problem', ctx.requestId, null, { page: b.page, message: b.message })
    })
  }
  private async note(q: Tx, kind: string, place: string, what: string, detail: string, who: { ctx?: Ctx; requestId: string }) {
    return (await q.one<{ kept: boolean }>('select note_problem($1, $2, $3, $4, $5, $6, $7) as kept', [kind, place, what, detail, who.requestId, who.ctx?.schoolId ?? null, who.ctx?.userId ?? null]))!.kept
  }

  /** Open ones first, the latest on top, with how many people met each and in which schools. */
  list() {
    // shortcut: shows the latest 200, add pages when there are more.
    return this.db.tx(this.scope, (q) =>
      q.rows(
        `select p.id, p.kind, p.place, p.what, p.detail, p.times, p.first_at, p.last_at, p.request_id, p.fixed_at, p.answer, count(x.user_id)::int as people,
           coalesce(array_agg(distinct s.name) filter (where s.id is not null), '{}') as schools
         from problems p left join problem_people x on x.problem_id = p.id left join schools s on s.id = x.school_id
         group by p.id order by p.fixed_at is not null, p.last_at desc limit 200`,
      ))
  }
  /** With an answer, everyone who met it gets an alert. */
  async fix(ctx: Ctx, id: string, answer: string) {
    await this.db.tx(this.scope, async (q) => {
      const p = await q.one<{ kind: string }>('update problems set fixed_at = now(), fixed_by = $2, answer = $3 where id = $1 and fixed_at is null returning kind', [id, ctx.userId, answer])
      if (!p) throw notFound('problem')
      if (!answer) return
      const people = await q.rows<{ user_id: string; school_id: string }>('select user_id, school_id from problem_people where problem_id = $1 and school_id is not null', [id])
      for (const [schoolId, some] of Map.groupBy(people, (x) => x.school_id)) {
        await enter(q, schoolId)
        await notify(q, schoolId, some.map((x) => x.user_id), 'problem', id, p.kind === 'report' ? `About the problem you reported: ${answer}` : answer, '/alerts')
      }
    })
  }
}

@Controller()
export class ProblemsController {
  constructor(private service: ProblemsService) {}
  @Post('problems') @HttpCode(204) @LoggedIn()
  async report(@Who() ctx: Ctx, @Body(new Valid(Report)) b: z.infer<typeof Report>) {
    await this.service.report(ctx, b)
  }
  @Post('problems/screen') @HttpCode(204) @LoggedIn()
  async screen(@Who() ctx: Ctx, @Body(new Valid(Screen)) b: z.infer<typeof Screen>) {
    await this.service.screen(ctx, b)
  }
  @Get('platform/problems') @PlatformOwner()
  list() {
    return this.service.list()
  }
  @Put('platform/problems/:id') @HttpCode(204) @PlatformOwner()
  async fix(@Who() ctx: Ctx, @Param('id') id: string, @Body(new Valid(Fixed)) b: z.infer<typeof Fixed>) {
    await this.service.fix(ctx, id, b.answer)
  }
}
