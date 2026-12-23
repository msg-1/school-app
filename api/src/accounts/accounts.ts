import { Body, Controller, Get, Header, HttpCode, Injectable, Param, Post, Query } from '@nestjs/common'
import { z } from 'zod'
import { monthDays } from '../attendance/attendance.service.js'
import { audit } from '../audit/audit.service.js'
import { type Ctx, type SchoolCtx, Who } from '../common/context.js'
import { Db, type Tx } from '../common/db.js'
import { AppError, notFound } from '../common/errors.js'
import { LoggedIn, Needs } from '../common/guard.js'
import { csv, MODES, paise, rupees } from '../common/money.js'
import { date, id, optionalText, text, Valid } from '../common/validate.js'
import { FeesRepository } from '../fees/fees.repository.js'
import { FeesService } from '../fees/fees.service.js'
import { notify, unnotify } from '../diary/notifications.js'
import { SettingsService } from '../settings/settings.service.js'

const month = z.string().regex(/^20\d\d-(0[1-9]|1[0-2])$/, 'Choose a month.')
const Month = z.object({ month })
const Find = z.object({ find: z.string().trim().max(60).default(''), page: z.coerce.number().int().min(1).max(10_000).default(1), sort: z.enum(['new', 'old', 'high', 'az']).default('new') })
const PAID_ORDER = { new: 'p.paid_on desc, p.seq desc', old: 'p.paid_on, p.seq', high: 'p.amount_paise desc, p.seq desc', az: `lower(p.receipt->'student'->>'name'), p.seq desc` }
const common = { amountPaise: paise, mode: z.enum(MODES, 'Choose how it was paid.'), paidOn: date, note: optionalText(200), requestKey: z.uuid() }
const Expense = z.object({ ...common, category: text('what it was for', 60), paidTo: text('who was paid', 100) })
const Line = z.object({ name: text('a name for each part', 40), amountPaise: paise })
/** What the salary is made of. It is written on the payslip. */
const Parts = z.object({ earnings: z.array(Line).min(1, 'Add at least one earning.').max(12), deductions: z.array(Line).max(12) })
const total = (list: Line[]) => list.reduce((n, l) => n + l.amountPaise, 0)
const Salary = z.object({ ...common, staffId: id, month, parts: Parts.nullish().transform((v) => v ?? null) })
  .refine((s) => !s.parts || total(s.parts.earnings) - total(s.parts.deductions) === s.amountPaise, { message: 'Earnings less deductions must be the amount paid.', path: ['amountPaise'] })
const Reason = z.object({ reason: text('a reason', 200) })
type Common = { amountPaise: number; mode: string; paidOn: string; note: string; requestKey: string }
type Line = z.infer<typeof Line>
type Parts = z.infer<typeof Parts>
type Out = Common & { category: string; paidTo: string; staffId: string | null; month: string | null; parts: Parts | null }
const monthName = (m: string) => new Date(`${m}-01`).toLocaleDateString('en-IN', { month: 'long', year: 'numeric', timeZone: 'UTC' })

/** Each row is money that moved on a day. Cancelling adds a second row on the day it was cancelled, so earlier months keep their closing balance. */
const LEDGER = `
  select p.id, 'payment' as kind, p.paid_on as on_date, p.amount_paise as amount, p.mode, p.receipt->'student'->>'name' as who, 'Receipt ' || p.receipt_no as what, p.received_by as user_id, p.created_at, p.reversed_on is not null as is_reversed, false as is_reversal from payments p
  union all select p.id, 'payment', p.reversed_on, -p.amount_paise, p.mode, p.receipt->'student'->>'name', 'Receipt ' || p.receipt_no || ' cancelled: ' || p.reverse_reason, p.reversed_by, p.created_at, true, true from payments p where p.reversed_on is not null
  union all select e.id, case when e.staff_id is null then 'expense' else 'salary' end, e.paid_on, -e.amount_paise, e.mode, e.paid_to, concat_ws(': ', e.category, nullif(e.note, '')), e.paid_by, e.created_at, e.reversed_on is not null, false from expenses e
  union all select e.id, case when e.staff_id is null then 'expense' else 'salary' end, e.reversed_on, e.amount_paise, e.mode, e.paid_to, e.category || ' cancelled: ' || e.reverse_reason, e.reversed_by, e.created_at, true, true from expenses e where e.reversed_on is not null`

@Injectable()
export class AccountsRepository {
  async before(q: Tx, day: string | null) {
    return (await q.one<{ total: number }>(`select coalesce(sum(amount), 0)::bigint as total from (${LEDGER}) l where $1::date is null or on_date < $1`, [day]))!.total
  }
  /** Everything received and paid out since the school started here. */
  toDate(q: Tx) {
    return q.one<{ received: number; expenses: number; salaries: number }>(
      `select coalesce(sum(amount) filter (where kind = 'payment'), 0)::bigint as received, coalesce(-sum(amount) filter (where kind = 'expense'), 0)::bigint as expenses, coalesce(-sum(amount) filter (where kind = 'salary'), 0)::bigint as salaries from (${LEDGER}) l`,
    )
  }
  /** Fee payments, newest first. Finds by name, admission number or receipt number, as they were on the receipt. */
  async payments(q: Tx, find: string, page: number, sort: keyof typeof PAID_ORDER, size: number) {
    const where = `where $1 = '' or p.receipt->'student'->>'name' ilike $2 or p.receipt->'student'->>'admissionNo' ilike $2 or p.receipt_no ilike $2`
    const params = [find, `%${find.replace(/[\\%_]/g, '\\$&')}%`]
    const sum = (await q.one<{ total: number; amount: number }>(`select count(*)::int as total, coalesce(sum(p.amount_paise) filter (where p.reversed_on is null), 0)::bigint as amount from payments p ${where}`, params))!
    const rows = await q.rows(
      `select p.id, p.student_id, p.receipt_no, p.paid_on, p.amount_paise, p.mode, p.reference, p.reversed_on, p.reverse_reason, p.receipt->'student' as student, p.receipt->'parts' as parts, trim(s.first_name || ' ' || s.last_name) as received_by
       from payments p left join staff s on s.user_id = p.received_by and s.school_id = p.school_id ${where} order by ${PAID_ORDER[sort]} limit ${size} offset $3`,
      [...params, (page - 1) * size],
    )
    return { ...sum, size, rows }
  }
  entries(q: Tx, from: string, to: string) {
    return q.rows(
      `select l.id, l.kind, l.on_date, l.amount, l.mode, l.who, l.what, l.is_reversed, l.is_reversal, x.staff_id, x.salary_month, trim(s.first_name || ' ' || s.last_name) as entered_by
       from (${LEDGER}) l left join expenses x on x.id = l.id left join staff s on s.user_id = l.user_id and s.school_id = current_school() where l.on_date between $1 and $2 order by l.on_date desc, l.created_at desc, l.is_reversal desc`,
      [from, to],
    )
  }
  /** Discounts and waivers: money the school chose not to take. They never change the balance. */
  reductions(q: Tx, from: string, to: string) {
    return q.rows(
      `select r.id, r.kind, r.given_on as on_date, r.amount_paise as amount, trim(c.first_name || ' ' || c.last_name) as who, f.name || ': ' || r.reason as what, r.reversed_on is not null or f.is_cancelled as is_reversed,
         trim(s.first_name || ' ' || s.last_name) as entered_by
       from fee_reductions r join student_fees f on f.id = r.student_fee_id join students c on c.id = f.student_id left join staff s on s.user_id = r.given_by and s.school_id = r.school_id
       where r.given_on between $1 and $2 order by r.given_on desc, r.created_at desc`,
      [from, to],
    )
  }
  byRequest(q: Tx, key: string) {
    return q.one('select id, amount_paise from expenses where request_key = $1', [key])
  }
  async add(q: Tx, schoolId: string, e: Out, userId: string) {
    return (await q.one<{ id: string }>(
      `insert into expenses (school_id, category, paid_to, staff_id, salary_month, amount_paise, mode, paid_on, note, request_key, paid_by, salary_parts)
       values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12) on conflict (school_id, request_key) do nothing returning id`,
      [schoolId, e.category, e.paidTo, e.staffId, e.month, e.amountPaise, e.mode, e.paidOn, e.note, e.requestKey, userId, e.parts && JSON.stringify(e.parts)],
    ))?.id
  }
  expense(q: Tx, id: string) {
    return q.one('select * from expenses where id = $1', [id])
  }
  staffMember(q: Tx, id: string) {
    return q.one<{ name: string }>(`select trim(first_name || ' ' || last_name) as name from staff where id = $1`, [id])
  }
  /** Everyone who works here, with that month's attendance, what was paid for it, and the amount paid last time. */
  salaries(q: Tx, m: string, from: string, to: string) {
    return q.rows(
      `select s.id, trim(s.first_name || ' ' || s.last_name) as name,
         (select count(*)::int from staff_attendance a where a.staff_id = s.id and a.date between $2 and $3 and a.status = 'present') as present,
         (select count(*)::int from staff_attendance a where a.staff_id = s.id and a.date between $2 and $3 and a.status = 'half') as half,
         (select count(*)::int from staff_attendance a where a.staff_id = s.id and a.date between $2 and $3 and a.status = 'absent') as absent,
         (select count(*)::int from staff_attendance a where a.staff_id = s.id and a.date between $2 and $3 and a.status = 'leave') as leave,
         coalesce((select sum(e.amount_paise) from expenses e where e.staff_id = s.id and e.salary_month = $1 and e.reversed_on is null), 0)::bigint as paid_paise,
         (select e.amount_paise from expenses e where e.staff_id = s.id and e.salary_month < $1 and e.reversed_on is null order by e.salary_month desc, e.created_at desc limit 1) as last_paise,
         (select e.salary_parts from expenses e where e.staff_id = s.id and e.salary_month < $1 and e.reversed_on is null order by e.salary_month desc, e.created_at desc limit 1) as last_parts
       from staff s where s.is_active or exists (select 1 from staff_attendance a where a.staff_id = s.id and a.date between $2 and $3) order by lower(s.first_name), lower(s.last_name)`,
      [m, from, to],
    )
  }
  /** What was paid to one person, for one month or for all. */
  paid(q: Tx, staffId: string, m: string | null) {
    return q.rows<{ salary_month: string; amount_paise: number; mode: string; paid_on: string; note: string; salary_parts: Parts | null }>(
      `select salary_month, amount_paise, mode, paid_on, note, salary_parts from expenses where staff_id = $1 and reversed_on is null and ($2::text is null or salary_month = $2) order by salary_month desc, paid_on, created_at`, [staffId, m])
  }
  person(q: Tx, id: string) {
    return q.one(`select s.user_id, trim(s.first_name || ' ' || s.last_name) as name, s.qualification, array(select r.role from staff_roles r where r.staff_id = s.id order by r.role) as roles from staff s where s.id = $1`, [id])
  }
}

@Injectable()
export class AccountsService {
  constructor(private db: Db, private repo: AccountsRepository, private fees: FeesService, private feesRepo: FeesRepository, private settings: SettingsService) {}

  private async read(q: Tx, m: string) {
    const days = monthDays(m)
    const [from, to] = [days[0]!, days.at(-1)!]
    const start = ((await this.settings.values(q)).openingBalance as number) * 100
    const opening = start + (await this.repo.before(q, from))
    const entries = await this.repo.entries(q, from, to)
    const sum = (kinds: string[]) => entries.filter((e) => kinds.includes(e.kind)).reduce((n, e) => n + (e.amount as number), 0)
    const [received, expenses, salaries] = [sum(['payment']), -sum(['expense']), -sum(['salary'])]
    const toDate = (await this.repo.toDate(q))!
    return { month: m, balance: start + toDate.received - toDate.expenses - toDate.salaries, start, toDate, opening, received, expenses, salaries, closing: opening + received - expenses - salaries, entries, reductions: await this.repo.reductions(q, from, to) }
  }
  month(ctx: SchoolCtx, m: string) {
    return this.db.tx(ctx, async (q) => {
      const approver = ctx.access.accounts === 'edit' && (await this.fees.canApprove(q, ctx))
      return { ...(await this.read(q, m)), canApprove: approver }
    })
  }
  payments(ctx: SchoolCtx, f: z.infer<typeof Find>) {
    return this.db.tx(ctx, (q) => this.repo.payments(q, f.find, f.page, f.sort, 50))
  }
  exportMonth(ctx: SchoolCtx, m: string) {
    return this.db.tx(ctx, async (q) => {
      const a = await this.read(q, m)
      await audit(q, ctx, 'exported', 'accounts', m, null, { entries: a.entries.length })
      const names: Record<string, string> = { payment: 'Fees', expense: 'Expense', salary: 'Salary' }
      return csv([['Date', 'Type', 'Name', 'Details', 'Paid by', 'Received (₹)', 'Paid out (₹)', 'Entered by'],
        ['', 'Opening balance', '', '', '', a.opening / 100, '', ''],
        ...a.entries.toReversed().map((e) => [e.on_date, names[e.kind], e.who, e.what, e.mode, e.kind === 'payment' ? e.amount / 100 : '', e.kind === 'payment' ? '' : -e.amount / 100, e.entered_by]),
        ['', 'Closing balance', '', '', '', a.closing / 100, '', '']])
    })
  }

  addExpense(ctx: SchoolCtx, b: Common & { category: string; paidTo: string }) {
    return this.db.tx(ctx, (q) => this.payOut(q, ctx, { ...b, staffId: null, month: null, parts: null }))
  }
  salaries(ctx: SchoolCtx, m: string) {
    const days = monthDays(m)
    return this.db.tx(ctx, (q) => this.repo.salaries(q, m, days[0]!, days.at(-1)!))
  }
  paySalary(ctx: SchoolCtx, b: Common & { staffId: string; month: string; parts: Parts | null }) {
    return this.db.tx(ctx, async (q) => {
      const s = await this.repo.staffMember(q, b.staffId)
      if (!s) throw notFound('staff member')
      if (b.month > (await this.feesRepo.today(q)).slice(0, 7)) throw new AppError(400, 'INVALID_INPUT', 'Choose this month or an earlier one.')
      return this.payOut(q, ctx, { ...b, category: `Salary for ${monthName(b.month)}`, paidTo: s.name })
    })
  }
  /** One payslip for the month, also when it was paid in parts. A payment without parts is one line. */
  payslip(ctx: SchoolCtx, staffId: string, m: string) {
    return this.db.tx(ctx, async (q) => {
      const staff = await this.repo.person(q, staffId)
      const paid = staff ? await this.repo.paid(q, staffId, m) : []
      if (!staff || !paid.length) throw notFound('payslip')
      const add = (lists: Line[][]) => {
        const sums = new Map<string, Line>()
        for (const l of lists.flat()) sums.set(l.name.toLowerCase(), { name: sums.get(l.name.toLowerCase())?.name ?? l.name, amountPaise: (sums.get(l.name.toLowerCase())?.amountPaise ?? 0) + l.amountPaise })
        return [...sums.values()]
      }
      const days = monthDays(m)
      const { user_id: _, ...who } = staff
      return {
        month: m, staff: who, school: await this.feesRepo.school(q),
        earnings: add(paid.map((p) => p.salary_parts?.earnings ?? [{ name: 'Salary', amountPaise: p.amount_paise }])),
        deductions: add(paid.map((p) => p.salary_parts?.deductions ?? [])),
        netPaise: paid.reduce((n, p) => n + p.amount_paise, 0),
        payments: paid.map((p) => ({ paidOn: p.paid_on, mode: p.mode, amountPaise: p.amount_paise })),
        attendance: ctx.modules?.includes('attendance') === false ? null : (await this.repo.salaries(q, m, days[0]!, days.at(-1)!)).filter((s) => s.id === staffId).map((s) => ({ present: s.present, half: s.half, absent: s.absent, leave: s.leave }))[0] ?? null,
      }
    })
  }
  /** Their own only. Everyone who works here has these, whatever their role is. */
  private own(ctx: Ctx) {
    if (ctx.mustChangePassword) throw new AppError(403, 'CHANGE_PASSWORD', 'Set your own password to continue.')
    if (!ctx.schoolId || !ctx.staffId || ctx.modules?.includes('fees') === false) throw new AppError(403, 'NOT_ALLOWED', 'There are no payslips here for you.')
    return ctx as SchoolCtx
  }
  ownPayslips(who: Ctx) {
    const ctx = this.own(who)
    return this.db.tx(ctx, async (q) => [...Map.groupBy(await this.repo.paid(q, ctx.staffId, null), (p) => p.salary_month)].map(([m, list]) => ({ month: m, netPaise: list.reduce((n, p) => n + p.amount_paise, 0), paidOn: list.at(-1)!.paid_on })))
  }
  ownPayslip(who: Ctx, m: string) {
    const ctx = this.own(who)
    return this.payslip(ctx, ctx.staffId, m)
  }
  private async payOut(q: Tx, ctx: SchoolCtx, e: Out) {
    await this.fees.checkDay(q, ctx, e.paidOn)
    const id = await this.repo.add(q, ctx.schoolId, e, ctx.userId)
    // Sent twice, such as by a double click: it is already saved.
    if (!id) {
      const again = (await this.repo.byRequest(q, e.requestKey))!
      if (again.amount_paise !== e.amountPaise) throw new AppError(409, 'ALREADY_SAVED', 'This was already saved with another amount. Refresh the page.')
      return { id: again.id }
    }
    await audit(q, ctx, 'paid', e.staffId ? 'salary' : 'expense', id, null, { paidTo: e.paidTo, for: e.category, amount: rupees(e.amountPaise), mode: e.mode, paidOn: e.paidOn, note: e.note, ...(e.parts && { parts: [...e.parts.earnings.map((l) => `${l.name} ${rupees(l.amountPaise)}`), ...e.parts.deductions.map((l) => `${l.name} −${rupees(l.amountPaise)}`)] }) })
    const person = e.staffId && (await this.repo.person(q, e.staffId))
    if (person) await notify(q, ctx.schoolId, [person.user_id], 'payslip', id, `Your salary for ${monthName(e.month!)} is recorded. You can open the payslip.`, `/payslips/${e.month}`)
    return { id }
  }
  reverse(ctx: SchoolCtx, id: string, reason: string) {
    return this.db.tx(ctx, async (q) => {
      await this.fees.checkApprover(q, ctx)
      const e = await this.repo.expense(q, id)
      if (!e) throw notFound('expense')
      if (!(await this.feesRepo.reverse(q, 'expenses', id, ctx.userId, reason))) throw new AppError(409, 'ALREADY_REVERSED', 'This was already cancelled.')
      await unnotify(q, 'payslip', [id])
      await audit(q, ctx, 'cancelled', e.staff_id ? 'salary' : 'expense', id, { paidTo: e.paid_to, for: e.category, amount: rupees(e.amount_paise) }, { reason })
    })
  }
}

@Controller('accounts')
export class AccountsController {
  constructor(private service: AccountsService) {}
  @Get() @Needs('accounts', 'view')
  month(@Who() ctx: SchoolCtx, @Query(new Valid(Month)) m: z.infer<typeof Month>) {
    return this.service.month(ctx, m.month)
  }
  @Get('export') @Needs('accounts', 'view') @Header('Content-Type', 'text/csv; charset=utf-8') @Header('Content-Disposition', 'attachment; filename="accounts.csv"')
  export(@Who() ctx: SchoolCtx, @Query(new Valid(Month)) m: z.infer<typeof Month>) {
    return this.service.exportMonth(ctx, m.month)
  }
  @Get('payments') @Needs('accounts', 'view')
  payments(@Who() ctx: SchoolCtx, @Query(new Valid(Find)) f: z.infer<typeof Find>) {
    return this.service.payments(ctx, f)
  }
  @Get('salaries') @Needs('accounts', 'view')
  salaries(@Who() ctx: SchoolCtx, @Query(new Valid(Month)) m: z.infer<typeof Month>) {
    return this.service.salaries(ctx, m.month)
  }
  @Get('payslips/:staffId') @Needs('accounts', 'view')
  payslip(@Who() ctx: SchoolCtx, @Param('staffId') staffId: string, @Query(new Valid(Month)) m: z.infer<typeof Month>) {
    return this.service.payslip(ctx, staffId, m.month)
  }
  @Post('expenses') @Needs('accounts', 'edit')
  expense(@Who() ctx: SchoolCtx, @Body(new Valid(Expense)) b: z.infer<typeof Expense>) {
    return this.service.addExpense(ctx, b)
  }
  @Post('salaries') @Needs('accounts', 'edit')
  salary(@Who() ctx: SchoolCtx, @Body(new Valid(Salary)) b: z.infer<typeof Salary>) {
    return this.service.paySalary(ctx, b)
  }
  @Post('expenses/:id/reverse') @HttpCode(204) @Needs('accounts', 'edit')
  async reverse(@Who() ctx: SchoolCtx, @Param('id') expenseId: string, @Body(new Valid(Reason)) b: z.infer<typeof Reason>) {
    await this.service.reverse(ctx, expenseId, b.reason)
  }
}

/** For the person themself. */
@Controller('payslips')
export class PayslipsController {
  constructor(private service: AccountsService) {}
  @Get() @LoggedIn()
  list(@Who() ctx: Ctx) {
    return this.service.ownPayslips(ctx)
  }
  @Get(':month') @LoggedIn()
  one(@Who() ctx: Ctx, @Param(new Valid(Month)) m: z.infer<typeof Month>) {
    return this.service.ownPayslip(ctx, m.month)
  }
}
