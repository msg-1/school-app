import { createHash, randomBytes } from 'node:crypto'
import type { Request, Response } from 'express'

const NAME = 'sid'
/** Counted from the last day they used the app. */
export const SESSION_DAYS = 7

export const newToken = () => randomBytes(32).toString('base64url')
/** Only the hash is stored, so a leaked database cannot be used to log in. */
export const hashToken = (token: string) => createHash('sha256').update(token).digest('hex')

export const readCookie = (req: Request) => req.headers.cookie?.split('; ').find((c) => c.startsWith(`${NAME}=`))?.slice(NAME.length + 1)

const options = () => ({ httpOnly: true, sameSite: 'lax' as const, secure: process.env.NODE_ENV === 'production', path: '/' })
export const setCookie = (res: Response, token: string) => res.cookie(NAME, token, { ...options(), maxAge: SESSION_DAYS * 86_400_000 })
export const clearCookie = (res: Response) => res.clearCookie(NAME, options())
