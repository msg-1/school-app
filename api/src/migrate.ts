import { readdirSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import pg from 'pg'

const DIR = resolve(import.meta.dirname, '../migrations')

/** Runs each new file in api/migrations once, in number order. Needs the database owner's connection. */
export async function migrate(ownerUrl: string, appPassword: string) {
  const c = new pg.Client({ connectionString: ownerUrl })
  await c.connect()
  try {
    await c.query('select pg_advisory_lock(7241)')
    const role = await c.query(`select 1 from pg_roles where rolname = 'school_app'`)
    await c.query(`${role.rowCount ? 'alter' : 'create'} role school_app login nosuperuser nobypassrls password ${c.escapeLiteral(appPassword)}`)
    await c.query('create table if not exists migrations (name text primary key, ran_at timestamptz not null default now())')
    const done = new Set((await c.query('select name from migrations')).rows.map((r) => r.name))
    for (const name of readdirSync(DIR).filter((f) => f.endsWith('.sql')).sort()) {
      if (done.has(name)) continue
      await c.query('begin')
      try {
        await c.query(readFileSync(resolve(DIR, name), 'utf8'))
        await c.query('insert into migrations (name) values ($1)', [name])
        await c.query('commit')
      } catch (e) {
        await c.query('rollback')
        throw new Error(`Migration ${name} failed and was undone`, { cause: e })
      }
      console.log(`Ran ${name}`)
    }
  } finally {
    await c.end()
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const { OWNER_DATABASE_URL, APP_DB_PASSWORD } = process.env
  if (!OWNER_DATABASE_URL || !APP_DB_PASSWORD) throw new Error('Set OWNER_DATABASE_URL and APP_DB_PASSWORD')
  await migrate(OWNER_DATABASE_URL, APP_DB_PASSWORD)
}
