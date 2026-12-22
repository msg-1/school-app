import { z } from 'zod'

/** 12345650 paise is ₹1,23,456.50 */
export const rupees = (paise: number) => `₹${(paise / 100).toLocaleString('en-IN', { minimumFractionDigits: paise % 100 ? 2 : 0, maximumFractionDigits: 2 })}`

/** An amount in a request: whole paise, above zero, up to ₹1 crore. */
export const paise = z.int('Enter an amount.').min(1, 'Enter an amount above zero.').max(1_000_000_000, 'Enter an amount up to ₹1 crore.')
export const MODES = ['cash', 'upi', 'card', 'cheque', 'bank'] as const

/** Fills each limit in turn, oldest first. Null when the total does not fit. */
export function spread(total: number, limits: number[]): number[] | null {
  let left = total
  const parts = limits.map((l) => { const x = Math.min(l, left); left -= x; return x })
  return left ? null : parts
}

export type LateRule = { lateFee: 'none' | 'once' | 'day' | 'month'; lateFeeAmount: number; lateFeeGrace: number; lateFeeMax: number }
/** The late fee on one unpaid fee. Days are counted after the grace days, and a part month counts as a month. */
export function lateFee(dueOn: string, on: string, r: LateRule) {
  const days = Math.round((Date.parse(on) - Date.parse(dueOn)) / 86_400_000) - r.lateFeeGrace
  if (r.lateFee === 'none' || days <= 0) return 0
  const times = r.lateFee === 'once' ? 1 : r.lateFee === 'day' ? days : Math.ceil(days / 30)
  const total = times * r.lateFeeAmount
  return (r.lateFeeMax ? Math.min(total, r.lateFeeMax) : total) * 100
}

/** Opens in Excel. A leading = + - or @ would run as a formula there, so it is written as plain text. */
export function csv(rows: unknown[][]) {
  const cell = (v: unknown) => (typeof v === 'number' ? String(v) : `"${String(v ?? '').replace(/^[=+\-@\t\r]/, "'$&").replaceAll('"', '""')}"`)
  return '\ufeff' + rows.map((l) => l.map(cell).join(',')).join('\r\n')
}
