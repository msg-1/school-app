/**
 * Works out what to charge one student for one fee in one year, so that nobody pays twice for the same part of the year and nothing is forgotten.
 * Every charge remembers the yearly total it was a part of (`of`). So 6,000 of 24,000 stands for a quarter of the year, whatever the fee is called, costs or is split into later.
 * Nothing here reads the database: `FeesRepository.sync` brings the rows and saves the answer.
 */
export type Due = { id: string; dueOn: string; amount: number }
export type Charge = {
  id: string; instalmentId: string | null; part: number; batchId: string; dueOn: string; amount: number; of: number
  /** How much of its instalment it was meant to cover: 1, or less when an earlier payment covered the rest. */
  covers: number
  isCancelled: boolean
  /** Something was paid, taken off or added as a late fee, so it stays as it is. */
  touched: boolean
}
export type Stay = { from: string; to: string | null; batchId: string; wholeYear: boolean }
export type Fee = { dues: Due[]; charges: Charge[]; stays: Stay[]; yearStart: string }
export type Plan = {
  cancel: string[]
  /** `id` is null for a new charge. */
  charge: { id: string | null; instalmentId: string; part: number; dueOn: string; amount: number; of: number; covers: number }[]
}

const monthOf = (d: string) => `${d.slice(0, 8)}01`

/** `stays` are the student's sections this year, first to last. The last one is open and has these `dues`. */
export function plan({ dues, charges, stays, yearStart }: Fee): Plan {
  const now = stays.at(-1)!
  const sorted = dues.toSorted((a, b) => (a.dueOn < b.dueOn ? -1 : 1))
  const total = sorted.reduce((n, d) => n + d.amount, 0)
  // Next year's fees may be due before it begins, so someone there from the start owes from any day.
  const since = (s: Stay) => (s.from <= yearStart || (s === stays[0] && s.wholeYear) ? '' : monthOf(s.from))
  const start = since(now)
  const live = charges.filter((c) => !c.isCancelled)

  // The fee ran before this section, there or here. Then the months before count too.
  const ranBefore = stays.length > 1 && charges.some((c) => c.batchId !== now.batchId || c.dueOn < start)
  const wasHere = (d: string) => stays.some((s) => d >= since(s) && (s.to === null || d <= s.to))
  const wanted = sorted.length === 1
    ? [{ ...sorted[0]!, dueOn: !ranBefore && now.from > yearStart && sorted[0]!.dueOn < now.from ? now.from : sorted[0]!.dueOn }]
    : sorted.filter((d) => d.dueOn >= start || (ranBefore && wasHere(d.dueOn)))

  const linked = (d: Due) => live.filter((c) => c.touched && c.instalmentId === d.id)
  const isWanted = new Set(wanted.map((d) => d.id))
  // What was due before they came to this section stays owed, while the fee still exists here or it came from another section.
  const stays_ = (c: Charge) => c.touched || (stays.length > 1 && c.dueOn < start && (c.batchId !== now.batchId || dues.length > 0))
  const others = live.filter((c) => !(c.instalmentId && isWanted.has(c.instalmentId)))
  const cancel = others.filter((c) => !stays_(c)).map((c) => c.id)

  // Parts of the year that are covered already, but by no instalment of today, as money of today's total. The earliest instalments use them up.
  let covered = others.filter(stays_).reduce((n, c) => n + (c.amount / c.of) * total, 0)
  const left = wanted.map((d) => {
    let rest = d.amount
    for (const c of linked(d)) {
      // The same yearly total, spread in another way: rupee for rupee. A new price: what was charged covers its instalment at the old price.
      if (c.of === total) rest -= c.amount
      else rest -= c.covers * d.amount
    }
    if (rest < 0) { covered -= rest; rest = 0 }
    return rest
  })

  const charge: Plan['charge'] = []
  for (const [i, d] of wanted.entries()) {
    const used = Math.min(left[i]!, covered)
    covered -= used
    let amount = Math.round(left[i]! - used)
    // Less than a rupee left over from dividing is nothing.
    if (amount < d.amount && amount < 100) amount = 0
    const mine = charges.filter((c) => c.instalmentId === d.id)
    const free = mine.filter((c) => !c.touched).toSorted((a, b) => Number(a.isCancelled) - Number(b.isCancelled) || a.part - b.part)
    cancel.push(...free.slice(amount ? 1 : 0).filter((c) => !c.isCancelled).map((c) => c.id))
    if (amount) charge.push({ id: free[0]?.id ?? null, instalmentId: d.id, part: free[0]?.part ?? Math.max(-1, ...mine.map((c) => c.part)) + 1, dueOn: d.dueOn, amount, of: total, covers: amount / d.amount })
  }
  return { cancel, charge }
}
