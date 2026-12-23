import { Injectable } from '@nestjs/common'
import { audit } from '../audit/audit.service.js'
import type { SchoolCtx } from '../common/context.js'
import { Db, type Row, type Tx } from '../common/db.js'
import { AppError, notFound } from '../common/errors.js'
import { csv, lateFee, type LateRule, rupees, spread } from '../common/money.js'
import { notify } from '../diary/notifications.js'
import { SettingsService } from '../settings/settings.service.js'
import { StudentsRepository } from '../students/students.repository.js'
import { FeesRepository, type Instalment } from './fees.repository.js'

export type ItemInput = { name: string; applies: string; instalments: Instalment[] }
export type PaymentInput = {
  studentId: string; amountPaise: number; mode: string; paidOn: string; reference: string; requestKey: string
  parts: { chargeId: string; amountPaise: number }[]; lateFor: string[]
}
export type ReductionInput = { kind: 'discount' | 'waiver'; chargeIds: string[]; percent: number | null; amountPaise: number | null; reason: string }

const changed = () => new AppError(409, 'FEES_CHANGED', 'These fees have changed since you opened them. Nothing was saved. Refresh the page and try again.')

@Injectable()
export class FeesService {
  constructor(private db: Db, private repo: FeesRepository, private students: StudentsRepository, private settings: SettingsService) {}

  /** Discounts, waivers and cancelled receipts need an admin, unless the school trusts everyone who handles fees. */
  async canApprove(q: Tx, ctx: SchoolCtx) {
    return ctx.roles.includes('admin') || (await this.settings.values(q)).moneyApproval === 'everyone'
  }
  async checkApprover(q: Tx, ctx: SchoolCtx) {
    if (await this.canApprove(q, ctx)) return
    throw new AppError(403, 'NEEDS_ADMIN', 'Only the head can do this at your school.')
  }
  /** Money cannot be dated in the future, nor too far back except by an admin. */
  async checkDay(q: Tx, ctx: SchoolCtx, on: string) {
    const today = await this.repo.today(q)
    const late = (await this.settings.values(q)).entryLateDays as number
    if (on > today) throw new AppError(400, 'INVALID_INPUT', 'Choose today or an earlier day.', { paidOn: 'This day has not come yet.' })
    if (!ctx.roles.includes('admin') && Date.parse(today) - Date.parse(on) > late * 86_400_000)
      throw new AppError(400, 'INVALID_INPUT', `Only the head can enter money from more than ${late} days ago.`, { paidOn: 'This is too long ago.' })
  }
  /** See FeesRepository.turn. */
  turn(q: Tx) {
    return this.repo.turn(q)
  }
  async syncStudents(q: Tx, ids: string[], busFrom: string | null = null) {
    await this.repo.sync(q, ids, await this.settings.values(q), busFrom)
  }

  sections(ctx: SchoolCtx) {
    return this.db.tx(ctx, async (q) => ({ sections: await this.repo.batches(q), plan: (await this.settings.values(q)).feePlan }))
  }
  items(ctx: SchoolCtx, batchId: string) {
    return this.db.tx(ctx, async (q) => ({ section: await this.batch(q, batchId), items: await this.repo.items(q, batchId) }))
  }
  private async batch(q: Tx, id: string) {
    const b = (await this.repo.batches(q)).find((x) => x.id === id)
    if (!b) throw notFound('section')
    return b
  }
  private checkInstalments(list: Instalment[], from: string, to: string) {
    if (new Set(list.map((x) => x.dueOn)).size < list.length) throw new AppError(400, 'INVALID_INPUT', 'Two instalments have the same due date. Join them into one.')
    // Next year's fees are often due before the year starts.
    const early = new Date(Date.parse(from) - 180 * 86_400_000).toISOString().slice(0, 10)
    const bad = list.find((x) => x.dueOn < early || x.dueOn > to)
    if (bad) throw new AppError(400, 'INVALID_INPUT', `The due date ${bad.dueOn} is outside this academic year.`)
  }

  addItem(ctx: SchoolCtx, batchIds: string[], b: ItemInput) {
    return this.db.tx(ctx, async (q) => {
      await this.repo.turn(q)
      for (const id of new Set(batchIds)) {
        const s = await this.batch(q, id)
        this.checkInstalments(b.instalments, s.starts_on, s.ends_on)
        if ((await this.repo.items(q, id)).some((i) => i.name.toLowerCase() === b.name.toLowerCase())) throw new AppError(409, 'DUPLICATE', `${s.section} already has a fee called ${b.name}. Nothing was added.`)
        const itemId = await this.repo.addItem(q, ctx.schoolId, id, b.name, b.applies)
        await this.repo.setInstalments(q, ctx.schoolId, itemId, b.instalments)
        await audit(q, ctx, 'added', 'fee', itemId, null, this.show(s.section, b))
      }
      await this.syncStudents(q, await this.repo.studentsIn(q, batchIds))
    })
  }
  private show = (section: string, b: { name: string; applies: string; instalments: Instalment[] }) =>
    ({ section, name: b.name, appliesTo: b.applies, instalments: b.instalments.map((x) => `${x.dueOn}: ${rupees(x.amountPaise)}`) })

  changeItem(ctx: SchoolCtx, id: string, b: ItemInput) {
    return this.db.tx(ctx, async (q) => {
      await this.repo.turn(q)
      const { old, section } = await this.openItem(q, id)
      this.checkInstalments(b.instalments, section.starts_on, section.ends_on)
      if ((await this.repo.items(q, section.id)).some((i) => i.id !== id && i.name.toLowerCase() === b.name.toLowerCase())) throw new AppError(409, 'DUPLICATE', `${section.section} already has a fee called ${b.name}.`)
      await this.repo.updateItem(q, { ...old, batch_id: section.id }, b.name, b.applies)
      await this.repo.setInstalments(q, ctx.schoolId, id, b.instalments)
      await this.syncStudents(q, await this.repo.studentsIn(q, [section.id]))
      await audit(q, ctx, 'changed', 'fee', id, this.show(section.section, old as any), this.show(section.section, b))
    })
  }
  removeItem(ctx: SchoolCtx, id: string) {
    return this.db.tx(ctx, async (q) => {
      await this.repo.turn(q)
      const { old, section } = await this.openItem(q, id)
      await this.repo.removeItem(q, id)
      await this.syncStudents(q, await this.repo.studentsIn(q, [section.id]))
      await audit(q, ctx, 'removed', 'fee', id, this.show(section.section, old as any), null)
    })
  }
  private async openItem(q: Tx, id: string) {
    const i = await this.repo.item(q, id)
    if (!i) throw notFound('fee')
    if (i.status === 'passed') throw new AppError(409, 'BATCH_CLOSED', 'This year is over, so its fees cannot be changed.')
    const section = await this.batch(q, i.batch_id)
    return { old: (await this.repo.items(q, i.batch_id)).find((x) => x.id === id)!, section }
  }
  /** Copies fees the other sections do not have yet. Between years, due dates move along by a year. */
  copyItems(ctx: SchoolCtx, fromId: string, toIds: string[]) {
    return this.db.tx(ctx, async (q) => {
      await this.repo.turn(q)
      const from = await this.batch(q, fromId)
      const items = await this.repo.items(q, fromId)
      let added = 0
      for (const id of new Set(toIds)) {
        const to = await this.batch(q, id)
        const years = Number(to.starts_on.slice(0, 4)) - Number(from.starts_on.slice(0, 4))
        const move = (d: string) => `${Number(d.slice(0, 4)) + years}${d.slice(4)}`.replace(/^(\d{4})-02-29$/, (all, y) => (Number(y) % 4 ? `${y}-02-28` : all))
        const have = new Set((await this.repo.items(q, id)).map((i) => i.name.toLowerCase()))
        for (const i of items.filter((i) => !have.has(i.name.toLowerCase()))) {
          const instalments = (i.instalments as Instalment[]).map((x) => ({ dueOn: move(x.dueOn), amountPaise: x.amountPaise }))
          const itemId = await this.repo.addItem(q, ctx.schoolId, id, i.name, i.applies)
          await this.repo.setInstalments(q, ctx.schoolId, itemId, instalments)
          await audit(q, ctx, 'added', 'fee', itemId, null, this.show(to.section, { name: i.name, applies: i.applies, instalments }))
          added++
        }
      }
      await this.syncStudents(q, await this.repo.studentsIn(q, toIds))
      return { added }
    })
  }

  student(ctx: SchoolCtx, id: string) {
    return this.db.tx(ctx, async (q) => {
      const s = await this.find(q, id)
      const rule = await this.settings.values(q)
      const today = await this.repo.today(q)
      return {
        id: s.id, name: s.name, admissionNo: s.admission_no, section: s.section, exitedOn: s.exited_on, phone: s.phone, today, maxDiscount: rule.maxDiscount,
        canApprove: ctx.access.fees === 'edit' && (await this.canApprove(q, ctx)),
        ...(await this.account(q, id)), chosen: await this.repo.chosen(q, id), late: pickLate(rule),
      }
    })
  }
  /** What a student was charged, paid and still owes. Parents see the same. */
  async account(q: Tx, id: string) {
    const [charges, payments, reductions] = [await this.repo.charges(q, id), await this.repo.payments(q, id), await this.repo.reductions(q, id)]
    const today = await this.repo.today(q)
    const rule = pickLate(await this.settings.values(q))
    return {
      charges: charges.map(({ has_late, ...c }) => ({ ...c, late_paise: c.due_paise > 0 && !has_late && !c.late_for ? lateFee(c.due_on, today, rule) : 0 })),
      payments, reductions,
      due: charges.reduce((n, c) => n + c.due_paise, 0), overdue: charges.reduce((n, c) => n + (c.due_on < today ? c.due_paise : 0), 0),
    }
  }
  private async find(q: Tx, id: string) {
    const s = await this.students.find(q, id)
    if (!s) throw notFound('student')
    return s
  }
  setChosen(ctx: SchoolCtx, studentId: string, itemId: string, on: boolean) {
    return this.db.tx(ctx, async (q) => {
      await this.repo.turn(q)
      const s = await this.find(q, studentId)
      const i = (await this.repo.chosen(q, studentId)).find((x) => x.id === itemId)
      if (!i) throw notFound('fee')
      await this.repo.setChosen(q, ctx.schoolId, itemId, studentId, on)
      await this.syncStudents(q, [studentId])
      await audit(q, ctx, 'changed', 'optional fee', studentId, { name: s.name, fee: i.name, charged: i.is_on }, { charged: on })
    })
  }

  /** Saves a payment once, however many times it is sent. */
  pay(ctx: SchoolCtx, b: PaymentInput) {
    return this.db.tx(ctx, async (q) => {
      await this.repo.lock(q, [b.studentId])
      const again = await this.repo.byRequest(q, b.requestKey)
      if (again) {
        if (again.student_id !== b.studentId || again.amount_paise !== b.amountPaise) throw changed()
        return { id: again.id, receiptNo: again.receipt_no }
      }
      const s = await this.find(q, b.studentId)
      await this.checkDay(q, ctx, b.paidOn)
      const rule = await this.settings.values(q)
      const charges = new Map((await this.repo.charges(q, b.studentId)).map((c) => [c.id as string, c]))
      if (new Set(b.parts.map((p) => p.chargeId)).size < b.parts.length) throw changed()
      for (const p of b.parts) {
        const c = charges.get(p.chargeId)
        if (!c) throw changed()
        if (p.amountPaise > c.due_paise) throw new AppError(409, 'FEE_OVERPAID', `Only ${rupees(c.due_paise)} is due for ${c.name}. Nothing was saved.`)
      }
      const parts = b.parts.map((p) => ({ ...p, name: charges.get(p.chargeId)!.name as string, dueOn: charges.get(p.chargeId)!.due_on as string }))
      // shortcut: one late fee for each charge, added with its first late payment. Add more only if a school charges again on part payments.
      for (const id of new Set(b.lateFor)) {
        const c = charges.get(id)
        const amountPaise = c && c.due_paise > 0 && !c.has_late && !c.late_for ? lateFee(c.due_on, b.paidOn, pickLate(rule)) : 0
        if (!amountPaise) throw changed()
        parts.push({ chargeId: await this.repo.addLate(q, id, b.paidOn, amountPaise), amountPaise, name: `Late fee: ${c!.name}`, dueOn: b.paidOn })
      }
      if (!parts.length || parts.reduce((n, p) => n + p.amountPaise, 0) !== b.amountPaise) throw changed()

      const seq = await this.repo.nextSeq(q, ctx.schoolId)
      const receiptNo = `${rule.receiptStyle === 'year' ? `${await this.repo.yearOf(q, b.paidOn)}/` : rule.receiptStyle === 'letter' ? 'R-' : ''}${String(seq).padStart(5, '0')}`
      const receipt = { school: await this.repo.school(q), student: { name: s.name, admissionNo: s.admission_no, section: s.section, year: s.year }, parts: parts.map(({ name, dueOn, amountPaise }) => ({ name, dueOn, amountPaise })) }
      const id = await this.repo.addPayment(q, { ...b, schoolId: ctx.schoolId, userId: ctx.userId, seq, receiptNo, receipt })
      await this.repo.allocate(q, ctx.schoolId, id, b.studentId, parts)
      await audit(q, ctx, 'received', 'payment', id, null, { name: s.name, receiptNo, amount: rupees(b.amountPaise), mode: b.mode, paidOn: b.paidOn, for: parts.map((p) => `${p.name}: ${rupees(p.amountPaise)}`) })
      await this.tell(q, ctx, b.studentId, 'payment', id, `Payment of ${rupees(b.amountPaise)} received for ${s.name}. Receipt ${receiptNo}.`)
      return { id, receiptNo }
    })
  }
  private async tell(q: Tx, ctx: SchoolCtx, studentId: string, type: string, ref: string, body: string) {
    // The family of someone who left cannot open the page the alert leads to.
    if ((await this.find(q, studentId)).exited_on) return
    await notify(q, ctx.schoolId, (await this.students.parentsOf(q, [studentId])).map((p) => p.user_id), type, ref, body, `/my/fees?child=${studentId}`)
  }
  receipt(ctx: SchoolCtx, id: string) {
    return this.db.tx(ctx, async (q) => {
      const p = await this.repo.payment(q, id)
      if (!p) throw notFound('receipt')
      return { ...p, canApprove: await this.canApprove(q, ctx) }
    })
  }
  reversePayment(ctx: SchoolCtx, id: string, reason: string) {
    return this.db.tx(ctx, async (q) => {
      await this.repo.turn(q)
      await this.checkApprover(q, ctx)
      const p = await this.repo.payment(q, id)
      if (!p) throw notFound('receipt')
      await this.repo.lock(q, [p.student_id])
      if (!(await this.repo.reverse(q, 'payments', id, ctx.userId, reason))) throw new AppError(409, 'ALREADY_REVERSED', 'This receipt was already cancelled.')
      // What it held in place may now follow the fee structure again.
      await this.repo.dropLateOf(q, id)
      await this.syncStudents(q, [p.student_id])
      await audit(q, ctx, 'cancelled', 'payment', id, { receiptNo: p.receipt_no, name: p.receipt.student.name, amount: rupees(p.amount_paise) }, { reason })
      await this.tell(q, ctx, p.student_id, 'payment_cancelled', id, `Receipt ${p.receipt_no} for ${rupees(p.amount_paise)} was cancelled: ${reason}`)
    })
  }

  reduce(ctx: SchoolCtx, studentId: string, b: ReductionInput) {
    return this.db.tx(ctx, async (q) => {
      await this.checkApprover(q, ctx)
      await this.repo.lock(q, [studentId])
      const s = await this.find(q, studentId)
      const charges = (await this.repo.charges(q, studentId)).filter((c) => b.chargeIds.includes(c.id))
      if (!charges.length || charges.length !== new Set(b.chargeIds).size) throw changed()
      const max = (await this.settings.values(q)).maxDiscount as number
      const limits: number[] = []
      for (const c of charges) limits.push(b.kind === 'waiver' ? c.due_paise : Math.max(0, Math.min(c.due_paise, Math.round((c.amount_paise * max) / 100) - (await this.repo.discounted(q, c.id)))))
      const amounts = b.percent !== null ? charges.map((c) => Math.round((c.amount_paise * b.percent!) / 100)) : spread(b.amountPaise!, limits)
      if (!amounts || amounts.some((a, i) => a > limits[i]!))
        throw new AppError(409, b.kind === 'discount' ? 'DISCOUNT_LIMIT' : 'FEE_OVERPAID',
          b.kind === 'discount' ? `This is more than your school’s limit of ${max}% on each fee, or more than is still due. Use a waiver instead.` : 'This is more than is still due.')
      for (const [i, c] of charges.entries()) if (amounts[i]) await this.repo.addReduction(q, ctx.schoolId, c.id, b.kind, amounts[i]!, b.reason, ctx.userId)
      await audit(q, ctx, b.kind === 'discount' ? 'gave a discount to' : 'waived fees for', 'student', studentId, null, { name: s.name, reason: b.reason, fees: charges.map((c, i) => `${c.name} due ${c.due_on}: ${rupees(amounts[i]!)}`) })
    })
  }
  reverseReduction(ctx: SchoolCtx, id: string, reason: string) {
    return this.db.tx(ctx, async (q) => {
      await this.repo.turn(q)
      await this.checkApprover(q, ctx)
      const r = await this.repo.reduction(q, id)
      if (!r) throw notFound('discount')
      await this.repo.lock(q, [r.student_id])
      if (!(await this.repo.reverse(q, 'fee_reductions', id, ctx.userId, reason))) throw new AppError(409, 'ALREADY_REVERSED', 'This was already cancelled.')
      await this.syncStudents(q, [r.student_id])
      await audit(q, ctx, 'cancelled', r.kind, id, { name: (await this.find(q, r.student_id)).name, fee: r.name, amount: rupees(r.amount_paise) }, { reason })
    })
  }

  dues(ctx: SchoolCtx, batchId: string | null, overdueOnly: boolean) {
    return this.db.tx(ctx, (q) => this.repo.dues(q, batchId, overdueOnly))
  }
  exportDues(ctx: SchoolCtx, batchId: string | null, overdueOnly: boolean) {
    return this.db.tx(ctx, async (q) => {
      const rows = await this.repo.dues(q, batchId, overdueOnly)
      await audit(q, ctx, 'exported', 'fees due', ctx.schoolId, null, { students: rows.length })
      return csv([['Admission number', 'Name', 'Section', 'Phone', 'Past due (₹)', 'Total still to pay (₹)', 'Oldest due date'],
        ...rows.map((r) => [r.admission_no, r.name, r.section ?? 'Left', r.phone?.slice(3), r.overdue_paise / 100, r.due_paise / 100, r.since])])
    })
  }
  /** An alert to the parents of everyone with fees past their due date. At most one a day for each student. */
  remind(ctx: SchoolCtx, batchId: string | null) {
    return this.db.tx(ctx, async (q) => {
      const today = await this.repo.today(q)
      const rows = (await this.repo.dues(q, batchId, true)).filter((r) => !r.exited_on)
      const parents = Map.groupBy(await this.students.parentsOf(q, rows.map((r) => r.id)), (p) => p.student_id)
      for (const r of rows) if (parents.has(r.id)) await notify(q, ctx.schoolId, parents.get(r.id)!.map((p) => p.user_id), 'fee_due', `${r.id}/${today}`, `Fees of ${rupees(r.overdue_paise)} are due for ${r.name}.`, `/my/fees?child=${r.id}`)
      await audit(q, ctx, 'sent', 'fee reminders', ctx.schoolId, null, { students: parents.size })
      return { sent: parents.size, noLogin: rows.length - parents.size }
    })
  }
}

const pickLate = (s: Row): LateRule => ({ lateFee: s.lateFee, lateFeeAmount: s.lateFeeAmount, lateFeeGrace: s.lateFeeGrace, lateFeeMax: s.lateFeeMax })
