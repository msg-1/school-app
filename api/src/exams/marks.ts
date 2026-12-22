/** The sums behind report cards. No database here, so each rule is easy to check by hand. */

export type Band = { name: string; from: number }
export type Mark = { status: 'present' | 'absent' | 'excused'; theory: number; internal: number }
export type Paper = { subjectId: string; examId: string; theoryMax: number; internalMax: number }
export type Rules = { grades: Band[]; passPercent: number }

/** A whole percentage, half rounded up. Grades and passing both use this, so a card never says "33%" and "fail" at a pass mark of 33. */
export const whole = (percent: number) => Math.round(Number(percent.toFixed(6)))
export const gradeOf = (percent: number, bands: Band[]) => bands.find((b) => whole(percent) >= b.from)!.name

export type Line = { total: number; max: number; percent: number; absent: boolean }
/** One subject in one exam. Null when the student was excused, so it does not count. Absent counts as zero. */
export function line(p: Paper, m: Mark): Line | null {
  if (m.status === 'excused') return null
  const max = p.theoryMax + p.internalMax
  const absent = m.status === 'absent'
  const total = absent ? 0 : m.theory + m.internal
  return { total, max, percent: (total / max) * 100, absent }
}

/** One exam overall: all marks out of all marks. Null when nothing counted. */
export function examPercent(lines: Line[]) {
  const max = lines.reduce((n, l) => n + l.max, 0)
  return max ? (lines.reduce((n, l) => n + l.total, 0) / max) * 100 : null
}

/** One subject over the year. Exams the student was excused from drop out, and the others keep their share. */
export function yearPercent(parts: { weight: number; percent: number }[]) {
  const weight = parts.reduce((n, p) => n + p.weight, 0)
  return weight ? parts.reduce((n, p) => n + p.weight * p.percent, 0) / weight : null
}

/** 1, 2, 2, 4. Students without a result get no rank. */
export function ranks(percents: (number | null)[]) {
  return percents.map((p) => (p === null ? null : 1 + percents.filter((x) => x !== null && Number(x.toFixed(6)) > Number(p.toFixed(6))).length))
}
