import { randomInt } from 'node:crypto'
import { hash, verify } from '@node-rs/argon2'
import { z } from 'zod'

/**
 * Checking a password keeps one of Node's workers (four, or UV_THREADPOOL_SIZE) busy, and files and new database connections need them too.
 * Three at a time, so that a morning when everybody logs in does not stop those who are already in.
 */
const AT_ONCE = 3
let busy = 0
const line: (() => void)[] = []
async function inTurn<T>(work: () => Promise<T>) {
  if (busy < AT_ONCE) busy++
  else await new Promise<void>((go) => line.push(go)) // Takes over the place of the one that finished.
  try {
    return await work()
  } finally {
    const next = line.shift()
    if (next) next()
    else busy--
  }
}

export const hashPassword = (p: string) => inTurn(() => hash(p))
// Checked when no login matches, so a wrong name takes as long as a wrong password.
const NOBODY = await hash('no such login')
export const checkPassword = (stored: string | undefined, p: string) => inTurn(() => verify(stored || NOBODY, p)).then((ok) => ok && !!stored)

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
