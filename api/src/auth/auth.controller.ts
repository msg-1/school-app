import { Body, Controller, Get, HttpCode, Post, Res } from '@nestjs/common'
import type { Response } from 'express'
import { z } from 'zod'
import { type Ctx, Who } from '../common/context.js'
import { LoggedIn, Public } from '../common/guard.js'
import { newPassword } from '../common/passwords.js'
import { clearCookie, setCookie } from '../common/session.js'
import { id, text, Valid } from '../common/validate.js'
import { AuthService } from './auth.service.js'

const Login = z.object({ identifier: text('your phone, email or student login'), password: z.string({ error: 'Enter your password.' }).min(1, 'Enter your password.').max(200) })
const Change = z.object({ current: z.string().min(1, 'Enter your current password.').max(200), next: newPassword })
const Choose = z.object({ schoolId: id })

@Controller('auth')
export class AuthController {
  constructor(private service: AuthService) {}

  @Post('login') @HttpCode(204) @Public()
  async login(@Body(new Valid(Login)) b: z.infer<typeof Login>, @Res({ passthrough: true }) res: Response) {
    setCookie(res, await this.service.login(b.identifier, b.password))
  }
  @Post('logout') @HttpCode(204) @LoggedIn()
  async logout(@Who() ctx: Ctx, @Res({ passthrough: true }) res: Response) {
    await this.service.logout(ctx)
    clearCookie(res)
  }
  @Post('change-password') @HttpCode(204) @LoggedIn()
  async change(@Who() ctx: Ctx, @Body(new Valid(Change)) b: z.infer<typeof Change>) {
    await this.service.changePassword(ctx, b.current, b.next)
  }
  @Post('school') @HttpCode(204) @LoggedIn()
  async school(@Who() ctx: Ctx, @Body(new Valid(Choose)) b: z.infer<typeof Choose>) {
    await this.service.chooseSchool(ctx, b.schoolId)
  }
  @Post('tour-seen') @HttpCode(204) @LoggedIn()
  async tourSeen(@Who() ctx: Ctx) {
    await this.service.tourSeen(ctx)
  }
  @Get('me') @LoggedIn()
  me(@Who() ctx: Ctx) {
    return this.service.me(ctx)
  }
}
