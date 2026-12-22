import { Body, Controller, Delete, Get, Header, HttpCode, Param, Post, Put, Query } from '@nestjs/common'
import { z } from 'zod'
import { type SchoolCtx, Who } from '../common/context.js'
import { Needs } from '../common/guard.js'
import { MODES, paise } from '../common/money.js'
import { date, id, optionalText, text, Valid } from '../common/validate.js'
import { FeesService } from './fees.service.js'

const Item = z.object({
  name: text('a name', 60),
  applies: z.enum(['all', 'new', 'chosen']),
  instalments: z.array(z.object({ dueOn: date, amountPaise: paise })).min(1, 'Add at least one due date.').max(24, 'Use 24 due dates or fewer.'),
})
const sections = z.array(id).min(1, 'Choose at least one section.').max(200)
const NewItem = Item.extend({ batchIds: sections })
const Copy = z.object({ fromBatchId: id, toBatchIds: sections })
const Batch = z.object({ batch: id })
const Dues = z.object({ batch: id.optional(), all: z.literal('1').optional() })
const Remind = z.object({ batchId: id.nullish() })
const On = z.object({ on: z.boolean() })
const Reason = z.object({ reason: text('a reason', 200) })
const Reduction = z.object({
  kind: z.enum(['discount', 'waiver']),
  chargeIds: z.array(id).min(1, 'Choose at least one fee.').max(200),
  percent: z.number().gt(0, 'Enter a percentage above zero.').max(100, 'Enter 100 or less.').nullish().transform((v) => v ?? null),
  amountPaise: paise.nullish().transform((v) => v ?? null),
  reason: text('a reason', 200),
}).refine((r) => (r.percent === null) !== (r.amountPaise === null), { message: 'Enter an amount.', path: ['amountPaise'] })
const Payment = z.object({
  studentId: id,
  amountPaise: paise,
  mode: z.enum(MODES, 'Choose how it was paid.'),
  paidOn: date,
  reference: optionalText(80),
  requestKey: z.uuid(),
  parts: z.array(z.object({ chargeId: id, amountPaise: paise })).max(200),
  lateFor: z.array(id).max(200).default([]),
})

@Controller()
export class FeesController {
  constructor(private service: FeesService) {}

  @Get('fees/sections') @Needs('fees', 'view')
  sections(@Who() ctx: SchoolCtx) {
    return this.service.sections(ctx)
  }
  @Get('fees/items') @Needs('fees', 'view')
  items(@Who() ctx: SchoolCtx, @Query(new Valid(Batch)) b: z.infer<typeof Batch>) {
    return this.service.items(ctx, b.batch)
  }
  @Post('fees/items') @HttpCode(204) @Needs('fees', 'edit')
  async add(@Who() ctx: SchoolCtx, @Body(new Valid(NewItem)) { batchIds, ...b }: z.infer<typeof NewItem>) {
    await this.service.addItem(ctx, batchIds, b)
  }
  @Post('fees/copy') @Needs('fees', 'edit')
  copy(@Who() ctx: SchoolCtx, @Body(new Valid(Copy)) b: z.infer<typeof Copy>) {
    return this.service.copyItems(ctx, b.fromBatchId, b.toBatchIds)
  }
  @Put('fees/items/:id') @HttpCode(204) @Needs('fees', 'edit')
  async change(@Who() ctx: SchoolCtx, @Param('id') itemId: string, @Body(new Valid(Item)) b: z.infer<typeof Item>) {
    await this.service.changeItem(ctx, itemId, b)
  }
  @Delete('fees/items/:id') @HttpCode(204) @Needs('fees', 'edit')
  async remove(@Who() ctx: SchoolCtx, @Param('id') itemId: string) {
    await this.service.removeItem(ctx, itemId)
  }

  @Get('fees/dues') @Needs('fees', 'view')
  dues(@Who() ctx: SchoolCtx, @Query(new Valid(Dues)) d: z.infer<typeof Dues>) {
    return this.service.dues(ctx, d.batch ?? null, !d.all)
  }
  @Get('fees/dues/export') @Needs('fees', 'view') @Header('Content-Type', 'text/csv; charset=utf-8') @Header('Content-Disposition', 'attachment; filename="fees-due.csv"')
  exportDues(@Who() ctx: SchoolCtx, @Query(new Valid(Dues)) d: z.infer<typeof Dues>) {
    return this.service.exportDues(ctx, d.batch ?? null, !d.all)
  }
  @Post('fees/remind') @Needs('fees', 'edit')
  remind(@Who() ctx: SchoolCtx, @Body(new Valid(Remind)) b: z.infer<typeof Remind>) {
    return this.service.remind(ctx, b.batchId ?? null)
  }

  @Get('fees/students/:id') @Needs('fees', 'view')
  student(@Who() ctx: SchoolCtx, @Param('id') studentId: string) {
    return this.service.student(ctx, studentId)
  }
  @Put('fees/students/:id/items/:itemId') @HttpCode(204) @Needs('fees', 'edit')
  async choose(@Who() ctx: SchoolCtx, @Param('id') studentId: string, @Param('itemId') itemId: string, @Body(new Valid(On)) b: z.infer<typeof On>) {
    await this.service.setChosen(ctx, studentId, itemId, b.on)
  }
  @Post('fees/students/:id/reductions') @HttpCode(204) @Needs('fees', 'edit')
  async reduce(@Who() ctx: SchoolCtx, @Param('id') studentId: string, @Body(new Valid(Reduction)) b: z.infer<typeof Reduction>) {
    await this.service.reduce(ctx, studentId, b)
  }
  @Post('fees/reductions/:id/reverse') @HttpCode(204) @Needs('fees', 'edit')
  async reverseReduction(@Who() ctx: SchoolCtx, @Param('id') reductionId: string, @Body(new Valid(Reason)) b: z.infer<typeof Reason>) {
    await this.service.reverseReduction(ctx, reductionId, b.reason)
  }

  @Post('payments') @Needs('fees', 'edit')
  pay(@Who() ctx: SchoolCtx, @Body(new Valid(Payment)) b: z.infer<typeof Payment>) {
    return this.service.pay(ctx, b)
  }
  @Get('payments/:id') @Needs('fees', 'view')
  receipt(@Who() ctx: SchoolCtx, @Param('id') paymentId: string) {
    return this.service.receipt(ctx, paymentId)
  }
  @Post('payments/:id/reverse') @HttpCode(204) @Needs('fees', 'edit')
  async reverse(@Who() ctx: SchoolCtx, @Param('id') paymentId: string, @Body(new Valid(Reason)) b: z.infer<typeof Reason>) {
    await this.service.reversePayment(ctx, paymentId, b.reason)
  }
}
