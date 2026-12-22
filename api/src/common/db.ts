import { Injectable, type OnModuleDestroy } from '@nestjs/common'
import pg from 'pg'
import type { Ctx } from './context.js'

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
type Scope = Pick<Ctx, 'schoolId' | 'isPlatformOwner'>

@Injectable()
export class Db implements OnModuleDestroy {
  private pool = new pg.Pool({ connectionString: process.env.DATABASE_URL })

  constructor() {
    // When the database restarts, idle connections fail. Without this the whole server would stop; the pool simply opens new ones.
    this.pool.on('error', (e) => console.error(JSON.stringify({ error: `Database connection lost: ${e.message}` })))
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

  onModuleDestroy() {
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
