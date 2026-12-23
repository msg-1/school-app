import { Body, Controller, Delete, Get, HttpCode, Post, Req, Res } from '@nestjs/common'
import type { Request, Response } from 'express'
import { z } from 'zod'
import { type Ctx, Who } from '../common/context.js'
import { LoggedIn, PlatformOwner, Public } from '../common/guard.js'
import { newPassword } from '../common/passwords.js'
import { clearCookie, readCookie, setCookie } from '../common/session.js'
import { id, text, Valid } from '../common/validate.js'
import { AuthService } from './auth.service.js'

const digits = z.string().transform((v) => v.replace(/\s/g, '')).pipe(z.string().regex(/^\d{6}$/, 'Enter the 6 digits.'))
const Password = z.object({ password: z.string().min(1, 'Enter your password.').max(200) })
const SecondStep = Password.extend({ code: digits })
const Login = z.object({ identifier: text('your phone, email or student login'), password: z.string({ error: 'Enter your password.' }).min(1, 'Enter your password.').max(200), /** From the authenticator app, for who has turned that on. */ code: digits.optional() })
const Change = z.object({ current: z.string().min(1, 'Enter your current password.').max(200), next: newPassword })
const Choose = z.object({ schoolId: id })

@Controller('auth')
export class AuthController {
  constructor(private service: AuthService) {}

  @Post('login') @HttpCode(204) @Public()
  async login(@Body(new Valid(Login)) b: z.infer<typeof Login>, @Req() req: Request, @Res({ passthrough: true }) res: Response) {
    setCookie(res, await this.service.login(b, req))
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
  /** Shows a new secret. Nothing changes until a code made from it comes back. */
  @Post('second-step') @PlatformOwner()
  startSecondStep(@Who() ctx: Ctx, @Body(new Valid(Password)) b: z.infer<typeof Password>) {
    return this.service.startSecondStep(ctx, b.password)
  }
  @Post('second-step/confirm') @HttpCode(204) @PlatformOwner()
  async confirmSecondStep(@Who() ctx: Ctx, @Body(new Valid(z.object({ secret: z.string().regex(/^[A-Z2-7]{32}$/), code: digits, password: Password.shape.password }))) b: { secret: string; code: string; password: string }) {
    await this.service.confirmSecondStep(ctx, b)
  }
  @Delete('second-step') @HttpCode(204) @PlatformOwner()
  async stopSecondStep(@Who() ctx: Ctx, @Body(new Valid(SecondStep)) b: z.infer<typeof SecondStep>) {
    await this.service.stopSecondStep(ctx, b)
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
  async me(@Who() ctx: Ctx, @Req() req: Request, @Res({ passthrough: true }) res: Response) {
    // The screens ask this when they open and when someone comes back to them.
    if (await this.service.stay(ctx)) setCookie(res, readCookie(req)!)
    return this.service.me(ctx)
  }
}
