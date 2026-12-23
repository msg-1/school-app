import type { PipeTransform } from '@nestjs/common'
import { z } from 'zod'
import { AppError } from './errors.js'

/** Checks a request body. Use as @Body(new Valid(schema)). Unknown fields are dropped. */
export class Valid<T> implements PipeTransform<unknown, T> {
  constructor(private schema: z.ZodType<T>) {}
  transform(value: unknown): T {
    const r = this.schema.safeParse(value ?? {})
    if (r.success) return r.data
    const fields: Record<string, string> = {}
    for (const i of r.error.issues) fields[i.path.join('.') || 'form'] ??= i.message
    throw new AppError(400, 'INVALID_INPUT', Object.values(fields)[0]!, fields)
  }
}

export const text = (label: string, max = 120) =>
  z.string({ error: `Enter ${label}.` }).trim().min(1, `Enter ${label}.`).max(max, `Keep ${label} under ${max} characters.`)
export const optionalText = (max = 200) => z.string().trim().max(max, `Keep this under ${max} characters.`).default('')
export const id = z.uuid('Choose an item from the list.')
/** A year typed as 26 arrives as 0026. */
export const date = z.iso.date('Enter a date.').refine((d) => d >= '1900' && d < '2100', 'Enter the year with four digits.')

/** Accepts 98765 43210, 098765..., +91 98765... and stores +919876543210. Null when it is not an Indian mobile number. */
export function toPhone(raw: string): string | null {
  const m = raw.replace(/[\s()-]/g, '').match(/^(?:\+?91|0)?([6-9]\d{9})$/)
  return m ? `+91${m[1]}` : null
}
/** What someone types to log in, as it is stored: a phone, an email or a student's login name. */
export const loginName = (typed: string) => toPhone(typed) ?? typed.toLowerCase().replace(/\s+/g, '')
export const phone = z.string().trim().transform((v, c) => {
  if (!v) return null
  const p = toPhone(v)
  if (!p) c.addIssue({ code: 'custom', message: 'Enter a 10-digit mobile number.' })
  return p
})
export const email = z.string().trim().toLowerCase().transform((v, c) => {
  if (!v) return null
  if (!z.email().safeParse(v).success) c.addIssue({ code: 'custom', message: 'Enter a valid email address.' })
  return v
})
/** A person needs at least one way to log in. */
export const contact = <T extends { phone?: string | null; email?: string | null }>(v: T) => !!(v.phone || v.email)
export const contactMessage = { message: 'Enter a phone number or an email address.', path: ['phone'] }
