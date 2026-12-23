export type Class = { id: string; name: string; courseId: string; board: string | null }

const number = (name: string) => Number(/\d+/.exec(name)?.[0] ?? NaN)

/**
 * The class each one leads to. `classes` are in the order the school keeps them.
 * `end`: nothing comes after it here, so its students leave. `choose`: several could follow (Science or Commerce), or it is not clear. Then the office decides.
 */
export function classAfter(classes: Class[], c: Class): string | 'end' | 'choose' {
  const mine = number(c.name)
  const course = classes.filter((x) => x.courseId === c.courseId)
  const next = course[course.findIndex((x) => x.id === c.id) + 1]
  if (next && (Number.isNaN(mine) || Number.isNaN(number(next.name)) || number(next.name) === mine + 1)) return next.id
  // After UKG comes Class 1.
  const wanted = Number.isNaN(mine) ? 1 : mine + 1
  const follow = classes.filter((x) => number(x.name) === wanted)
  const same = follow.filter((x) => x.courseId === c.courseId || (x.board && x.board === c.board))
  if (same.length === 1) return same[0]!.id
  return follow.length || next || Number.isNaN(mine) ? 'choose' : 'end'
}
