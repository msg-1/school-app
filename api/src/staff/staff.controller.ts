import { Body, Controller, Get, HttpCode, Param, Post, Put } from '@nestjs/common'
import { z } from 'zod'
import { type SchoolCtx, Who } from '../common/context.js'
import { Needs } from '../common/guard.js'
import { ROLES } from '../common/permissions.js'
import { contact, contactMessage, email, optionalText, phone, text, Valid } from '../common/validate.js'
import { StaffService } from './staff.service.js'

const Staff = z
  .object({
    firstName: text('a first name', 60),
    lastName: optionalText(60),
    qualification: optionalText(120),
    phone: phone.nullish().transform((v) => v ?? null),
    email: email.nullish().transform((v) => v ?? null),
    roles: z.array(z.enum(ROLES)).min(1, 'Choose at least one role.').transform((v) => [...new Set(v)]),
    isActive: z.boolean().default(true),
    // Agrees that whoever is the head now stops being it.
    handOver: z.boolean().default(false),
  })
  .refine(contact, contactMessage)

@Controller('staff')
export class StaffController {
  constructor(private service: StaffService) {}
  @Get() @Needs('staff', 'view')
  list(@Who() ctx: SchoolCtx) {
    return this.service.list(ctx)
  }
  @Post() @Needs('staff', 'edit')
  create(@Who() ctx: SchoolCtx, @Body(new Valid(Staff)) b: z.infer<typeof Staff>) {
    return this.service.create(ctx, b)
  }
  @Put(':id') @HttpCode(204) @Needs('staff', 'edit')
  async update(@Who() ctx: SchoolCtx, @Param('id') id: string, @Body(new Valid(Staff)) b: z.infer<typeof Staff>) {
    await this.service.update(ctx, id, b)
  }
  @Post(':id/reset-password') @Needs('staff', 'edit')
  reset(@Who() ctx: SchoolCtx, @Param('id') id: string) {
    return this.service.resetPassword(ctx, id)
  }
  @Post(':id/ask-reset') @HttpCode(204) @Needs('staff', 'edit')
  async askReset(@Who() ctx: SchoolCtx, @Param('id') id: string) {
    await this.service.askReset(ctx, id)
  }
}
