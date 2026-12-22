import { randomInt } from 'node:crypto'
import { hash, verify } from '@node-rs/argon2'
import { z } from 'zod'

export const hashPassword = (p: string) => hash(p)
// Checked when no login matches, so a wrong name takes as long as a wrong password.
const NOBODY = await hash('no such login')
export const checkPassword = (stored: string | undefined, p: string) => verify(stored ?? NOBODY, p).then((ok) => ok && !!stored)

export const newPassword = z
  .string()
  .min(8, 'Use at least 8 characters.')
  .max(200, 'Use fewer than 200 characters.')
  .regex(/[A-Z]/, 'Add a capital letter.')
  .regex(/[a-z]/, 'Add a small letter.')
  .regex(/\d/, 'Add a number.')
  .regex(/[^A-Za-z0-9]/, 'Add a symbol, such as @ or #.')

/** Easy to read out over the phone: no 0/O or 1/l/I. Must be changed at first login. */
export function temporaryPassword() {
  const pick = (from: string, n: number) => Array.from({ length: n }, () => from[randomInt(from.length)]).join('')
  return `${pick('ABCDEFGHJKMNPQRSTUVWXYZ', 1)}${pick('abcdefghjkmnpqrstuvwxyz', 5)}@${pick('23456789', 4)}`
}
