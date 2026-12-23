import type { Request } from 'express'
import { AppError } from './errors.js'

/**
 * Counts what one internet address does. A school shares one address, so the limits leave room for many people.
 * shortcut: kept in memory, so it starts again with the server and counts for one server. Move it to the database when the app runs on several.
 */
export class PerAddress {
  private seen = new Map<string, number[]>()
  constructor(private most: number, private minutes: number) {}
  private recent(ip: string) {
    const list = (this.seen.get(ip) ?? []).filter((t) => t > Date.now() - this.minutes * 60_000)
    if (list.length) this.seen.set(ip, list)
    else this.seen.delete(ip)
    return list
  }
  /** One home has millions of the long kind of address, which all begin with the same four groups. */
  private from(req: Request) {
    const ip = req.ip ?? ''
    return ip.includes('.') ? ip : ip.split(':').slice(0, 4).join(':')
  }
  check(req: Request) {
    if (this.recent(this.from(req)).length >= this.most) throw new AppError(429, 'TOO_MANY_TRIES', 'Too many tries from this internet connection. Wait a few minutes, then try again.')
  }
  count(req: Request) {
    const ip = this.from(req)
    this.seen.set(ip, [...this.recent(ip), Date.now()])
    // Addresses that never come back must not fill the memory.
    if (this.seen.size > 10_000) for (const k of this.seen.keys()) this.recent(k)
  }
  /** Checks and counts at once, for what costs something each time. */
  use(req: Request) {
    this.check(req)
    this.count(req)
  }
}
