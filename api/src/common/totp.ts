import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto'

/** Codes of an authenticator app, as in RFC 6238: six digits, new every 30 seconds. */
const LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'
export const newSecret = () => [...randomBytes(32)].map((b) => LETTERS[b & 31]).join('')

export function codeAt(secret: string, step: number) {
  const bits = [...secret].map((c) => LETTERS.indexOf(c).toString(2).padStart(5, '0')).join('')
  const key = Buffer.from(bits.match(/.{8}/g)!.map((b) => parseInt(b, 2)))
  const count = Buffer.alloc(8)
  count.writeBigUInt64BE(BigInt(step))
  const h = createHmac('sha1', key).update(count).digest()
  return String((h.readUInt32BE(h.at(-1)! & 15) & 0x7fffffff) % 1_000_000).padStart(6, '0')
}
/** The 30 seconds a code belongs to, or null. One step early or late is fine, because phone clocks differ. A code works once, so `last` and older are refused. */
export function stepOf(secret: string, code: string, last: number, now = Date.now()) {
  const at = Math.floor(now / 30_000)
  return [at, at - 1, at + 1].find((s) => s > last && timingSafeEqual(Buffer.from(codeAt(secret, s)), Buffer.from(code.padEnd(6).slice(0, 6)))) ?? null
}
/** What the QR code holds. */
export const otpLink = (secret: string, who: string) => `otpauth://totp/${encodeURIComponent(`School app:${who}`)}?secret=${secret}&issuer=${encodeURIComponent('School app')}`
