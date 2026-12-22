/** 12345650 paise is ₹1,23,456.50 */
export const rupees = (paise: number) => `${paise < 0 ? '−' : ''}₹${(Math.abs(paise) / 100).toLocaleString('en-IN', { minimumFractionDigits: paise % 100 ? 2 : 0, maximumFractionDigits: 2 })}`

/** What someone typed, such as "1,250.50", as paise. NaN when it is not an amount. */
export function toPaise(typed: string) {
  const m = typed.replace(/[₹,\s]/g, '').match(/^(\d{1,9})(?:\.(\d{1,2}))?$/)
  return m ? Number(m[1]) * 100 + Number((m[2] ?? '').padEnd(2, '0')) : NaN
}
export const typed = (paise: number) => (paise ? (paise / 100).toFixed(paise % 100 ? 2 : 0) : '')

const ONES = ['', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen']
const TENS = ['', '', 'twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety']
function count(n: number): string {
  for (const [size, name] of [[1e7, 'crore'], [1e5, 'lakh'], [1000, 'thousand'], [100, 'hundred']] as const)
    if (n >= size) return `${count(Math.floor(n / size))} ${name}${n % size ? ` ${count(n % size)}` : ''}`
  return n < 20 ? ONES[n]! : `${TENS[Math.floor(n / 10)]}${n % 10 ? `-${ONES[n % 10]}` : ''}`
}
/** The amount in words, as receipts carry it. */
export function inWords(paise: number) {
  const [r, p] = [Math.floor(paise / 100), paise % 100]
  const words = [r && `${count(r)} rupee${r === 1 ? '' : 's'}`, p && `${count(p)} paise`].filter(Boolean).join(' and ')
  return `${words[0]!.toUpperCase()}${words.slice(1)} only`
}

/** Splits a year's fee into due dates on the 10th. Any odd rupees go on the first. */
export function plan(kind: string, total: number, from: string, to: string) {
  const step = { monthly: 1, quarterly: 3, term: 6 }[kind] ?? 100
  const dates: string[] = []
  for (let d = new Date(`${from.slice(0, 7)}-10T00:00:00Z`); d.toISOString().slice(0, 10) <= to; d.setUTCMonth(d.getUTCMonth() + step)) dates.push(d.toISOString().slice(0, 10))
  // A last stretch shorter than half a term is not a term of its own.
  if (kind === 'term') dates.splice(2)
  const each = Math.floor(total / dates.length / 100) * 100
  return dates.map((dueOn, i) => ({ dueOn, amountPaise: i ? each : total - each * (dates.length - 1) }))
}

type Due = { id: string; due_paise: number; late_paise: number }
/** Puts an amount on the oldest fees first. Each late fee is taken before its own fee, unless it is left out. */
export function allot(total: number, charges: Due[], noLate: string[]) {
  let left = total
  const parts: Record<string, number> = {}
  for (const c of charges) {
    const late = noLate.includes(c.id) ? 0 : c.late_paise
    if (left <= late) break
    parts[c.id] = Math.min(c.due_paise, left - late)
    left -= late + parts[c.id]!
  }
  return { parts, left }
}

/** Marks one save, so sending it twice records it once. `crypto.randomUUID` is missing on plain http, such as a school's own network. */
export function newKey() {
  const b = crypto.getRandomValues(new Uint8Array(16))
  b[6] = (b[6]! & 15) | 64
  b[8] = (b[8]! & 63) | 128
  return [...b].map((x, i) => ([4, 6, 8, 10].includes(i) ? '-' : '') + x.toString(16).padStart(2, '0')).join('')
}

export const MODES: Record<string, string> = { cash: 'Cash', upi: 'UPI', card: 'Card', cheque: 'Cheque', bank: 'Bank transfer' }
