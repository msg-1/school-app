import { Injectable, type OnApplicationShutdown } from '@nestjs/common'
import pg from 'pg'
import type { Ctx } from './context.js'
import { AppError } from './errors.js'

// Keep dates as 'YYYY-MM-DD' text: a JavaScript Date would shift them by time zone.
pg.types.setTypeParser(1082, (v) => v)
// Times as '09:00', without seconds.
pg.types.setTypeParser(1083, (v) => v.slice(0, 5))

// Money and counts as numbers. Paise stay exact up to ₹90 lakh crore.
pg.types.setTypeParser(20, Number)

export type Row = Record<string, any>
export type Tx = {
  rows<T = Row>(sql: string, params?: unknown[]): Promise<T[]>
  one<T = Row>(sql: string, params?: unknown[]): Promise<T | undefined>
}
type Scope = Pick<Ctx, 'schoolId' | 'isPlatformOwner'> & Partial<Pick<Ctx, 'userId' | 'once'>>

@Injectable()
export class Db implements OnApplicationShutdown {
  // The limits keep one stuck save from holding every connection, which would stop every school.
  private pool = new pg.Pool({
    connectionString: process.env.DATABASE_URL, max: 20, connectionTimeoutMillis: 5_000,
    lock_timeout: 8_000, statement_timeout: 30_000, idle_in_transaction_session_timeout: 30_000,
  })

  constructor() {
    // When the database restarts, idle connections fail. Without this the whole server would stop; the pool simply opens new ones.
    // The pool only listens to idle connections, so busy ones are heard here. Their query fails, and the pool drops them.
    this.pool.on('connect', (c) => c.on('error', () => {}))
    this.pool.on('error', (e) => console.error(JSON.stringify({ error: `Database connection lost: ${e.message}` })))
  }

  /** Fails when the database cannot be used. */
  ready() {
    return this.tx(null, (q) => q.one('select 1 from schools limit 1'))
  }

  /** Runs `work` in one transaction that can only see the given school's rows. No scope means no school's rows. */
  async tx<T>(scope: Scope | null, work: (q: Tx) => Promise<T>): Promise<T> {
    const c = await this.pool.connect()
    let broken: Error | undefined
    try {
      await c.query('begin')
      await c.query(`select set_config('app.school_id', $1, true), set_config('app.platform', $2, true)`, [
        scope?.schoolId ?? '',
        // Inside a school, the platform owner sees that school alone, like everybody else.
        scope?.isPlatformOwner && !scope.schoolId ? 'on' : 'off',
      ])
      const rows = async (sql: string, params: unknown[] = []) => (await c.query(sql, params)).rows as any[]
      // The same save sent again, because its answer was lost. The key is stored together with the save itself.
      if (scope?.once && !scope.once.used) {
        scope.once.used = true
        await rows(`delete from request_keys where key in (select key from request_keys where created_at < now() - interval '1 day' limit 20 for update skip locked)`)
        if (!(await rows('insert into request_keys (key, user_id) values ($1, $2) on conflict do nothing returning key', [scope.once.key, scope.userId])).length)
          throw new AppError(409, 'ALREADY_SAVED', 'This was saved when the connection was lost. Refresh the page to see it.')
      }
      const result = await work({ rows, one: async (sql, params) => (await rows(sql, params))[0] })
      await c.query('commit')
      return result
    } catch (e) {
      await c.query('rollback').catch((r: Error) => (broken = r))
      throw e
    } finally {
      c.release(broken)
    }
  }

  /** After the last request is answered. */
  onApplicationShutdown() {
    return this.pool.end()
  }
}

/** The rest of the transaction works in the given school. Only for work that is about several schools, such as a login used at two. */
export const enter = (q: Tx, schoolId: string) => q.rows(`select set_config('app.school_id', $1, true)`, [schoolId])

/** Today in India, whatever time zone the server runs in. */
export const TODAY = `(now() at time zone 'Asia/Kolkata')::date`

/** A board or class with its other names, such as "LKG / PP1 / Lower Kindergarten". */
export const NAMES = (t: string) => `${t}.name || coalesce(' / ' || replace(nullif(${t}.other_names, ''), ', ', ' / '), '')`
/** The heading that lists are grouped under: the board, then the class. */
export const HEADLINE = (course: string, standard: string) => `${NAMES(course)} || ' · ' || ${NAMES(standard)}`
