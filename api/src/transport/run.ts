/** The sums behind a live bus. No database here, so they can be checked by hand. */

export type Place = { lat: number; lng: number }

/** Metres between two places. */
export function metres(a: Place, b: Place) {
  const rad = (d: number) => (d * Math.PI) / 180
  const h = Math.sin(rad(b.lat - a.lat) / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(rad(b.lng - a.lng) / 2) ** 2
  return 2 * 6_371_000 * Math.asin(Math.sqrt(h))
}

/**
 * Which stop the bus is at, as its position in the trip, or -1.
 * A stop can have its own radius. Only the next two stops count, so passing near a later stop, or the same road twice, does not jump ahead.
 */
export function arrivedAt(bus: Place, stops: { lat: number | null; lng: number | null; radius?: number | null; reached: boolean }[], radius: number) {
  const next = stops.findLastIndex((s) => s.reached) + 1
  for (const i of [next, next + 1]) {
    const s = stops[i]
    if (s && s.lat !== null && s.lng !== null && metres(bus, { lat: s.lat, lng: s.lng }) <= (s.radius ?? radius)) return i
  }
  return -1
}

const minutes = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5))

const TOO_LATE = 15 * 60_000
/** When the bus should reach each stop still ahead: the usual gap, counted from the last stop reached. Null when not known, or so late that a guess would mislead. */
export function arrivals(stops: { usual: string | null; reachedAt: number | null }[], start: { usual: string | null; at: number }, now: number) {
  const last = stops.findLastIndex((s) => s.reachedAt !== null)
  const base = last >= 0 ? { usual: stops[last]!.usual, at: stops[last]!.reachedAt! } : start
  return stops.map((s, i) => {
    if (i <= last || s.usual === null || base.usual === null) return null
    const at = base.at + (minutes(s.usual) - minutes(base.usual)) * 60_000
    return now - at > TOO_LATE ? null : Math.max(now, at)
  })
}
