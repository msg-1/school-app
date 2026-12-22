import { Body, Controller, Get, HttpCode, Param, Post, Put } from '@nestjs/common'
import { z } from 'zod'
import { type SchoolCtx, Who } from '../common/context.js'
import { AdminOnly, Needs } from '../common/guard.js'
import { type Area, AREA_KEYS, LEVELS, ROLES } from '../common/permissions.js'
import { date, Valid } from '../common/validate.js'
import { SettingsService } from './settings.service.js'

const Change = z.object({ value: z.unknown(), from: date.nullish().transform((v) => v ?? null) })
const Permission = z.object({ role: z.enum(ROLES), area: z.enum(AREA_KEYS as [Area, ...Area[]]), access: z.enum(LEVELS) })

@Controller()
export class SettingsController {
  constructor(private service: SettingsService) {}

  @Get('settings') @Needs('settings', 'view')
  list(@Who() ctx: SchoolCtx) {
    return this.service.list(ctx)
  }
  @Get('settings/:key/history') @Needs('settings', 'view')
  history(@Who() ctx: SchoolCtx, @Param('key') key: string) {
    return this.service.history(ctx, key)
  }
  @Put('settings/:key') @HttpCode(204) @Needs('settings', 'edit')
  async change(@Who() ctx: SchoolCtx, @Param('key') key: string, @Body(new Valid(Change)) b: z.infer<typeof Change>) {
    await this.service.change(ctx, key, b.value, b.from)
  }
  @Post('settings/:key/undo') @HttpCode(204) @Needs('settings', 'edit')
  async undo(@Who() ctx: SchoolCtx, @Param('key') key: string) {
    await this.service.undo(ctx, key)
  }

  // Only an admin may change permissions: anyone else could give themselves more access.
  @Get('permissions') @AdminOnly()
  permissions(@Who() ctx: SchoolCtx) {
    return this.service.permissions(ctx)
  }
  @Put('permissions') @HttpCode(204) @AdminOnly()
  async setPermission(@Who() ctx: SchoolCtx, @Body(new Valid(Permission)) b: z.infer<typeof Permission>) {
    await this.service.setPermission(ctx, b.role, b.area, b.access)
  }
}
