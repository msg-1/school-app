/** The sums behind report cards. No database here, so each rule is easy to check by hand. */

export type Band = { name: string; from: number }
export type Mark = { status: 'present' | 'absent' | 'excused'; theory: number; internal: number }
export type Paper = { subjectId: string; examId: string; theoryMax: number; internalMax: number }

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

/** One subject of one student. `theory` and `internal` are percentages, or null when there is no such part. `total` out of `max` is for the overall percentage. */
export type Scored = { name: string; percent: number; theory: number | null; internal: number | null; total: number; max: number; own: number | null; passOn: string; gradeOnly: boolean; partOf: string }
const mean = (list: (number | null)[]) => { const has = list.filter((x) => x !== null); return has.length ? has.reduce((n, x) => n + x, 0) / has.length : null }

function grade(s: Scored, bands: Band[], usual: number) {
  const mark = s.own ?? usual
  const reaches = (percent: number | null) => percent === null || whole(percent) >= mark
  const pass = s.passOn === 'theory' && s.theory !== null ? reaches(s.theory) : reaches(s.percent) && (s.passOn !== 'both' || (reaches(s.theory) && reaches(s.internal)))
  const name = gradeOf(s.percent, bands)
  // Someone who passes by a lower mark of the subject gets at least the lowest passing grade.
  return { pass, grade: pass && bands.length > 1 && name === bands.at(-1)!.name ? bands.at(-2)!.name : name }
}

/**
 * The whole card. Papers that are parts of one subject are averaged, and pass or fail together. Subjects shown as a grade count for nothing.
 * `five`: the rule of ICSE and ISC, where five passed subjects with English are enough.
 */
export function judge(subjects: Scored[], bands: Band[], usual: number, five: boolean) {
  const parts = Map.groupBy(subjects.filter((s) => s.partOf && !s.gradeOnly), (s) => s.partOf)
  const joined = [...parts].map(([name, list]): Scored => ({
    ...list[0]!, name, percent: mean(list.map((s) => s.percent))!, theory: mean(list.map((s) => s.theory)), internal: mean(list.map((s) => s.internal)), total: mean(list.map((s) => s.total))!, max: mean(list.map((s) => s.max))!,
  }))
  const units = [...subjects.filter((s) => !s.partOf && !s.gradeOnly), ...joined].map((s) => ({ ...s, ...grade(s, bands, usual) }))
  const english = units.find((u) => /^(modern )?english/i.test(u.name))
  const passed = units.filter((u) => u.pass).length
  const max = units.reduce((n, u) => n + u.max, 0)
  return {
    lines: subjects.map((s) => (s.partOf || s.gradeOnly ? { grade: gradeOf(s.percent, bands), pass: null } : grade(s, bands, usual))),
    joined: units.filter((u) => u.partOf),
    percent: units.length ? { exam: (units.reduce((n, u) => n + u.total, 0) / max) * 100, year: mean(units.map((u) => u.percent))! } : null,
    pass: units.length ? (five ? passed >= Math.min(5, units.length) && english?.pass !== false : passed === units.length) : null,
  }
}
