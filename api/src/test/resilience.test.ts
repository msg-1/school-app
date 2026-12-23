// One school's trouble, or the database's, must not stop the others.
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { after, before, test } from 'node:test'
import { checkPassword, hashPassword } from '../common/passwords.js'
import { classroom, ok, person, start, type World } from './setup.js'

let w: World
before(async () => { w = await start() })
after(() => w.stop())

test('the server survives losing its database connections in the middle of requests', async () => {
  const seen: number[] = []
  let stop = false
  const busy = Array.from({ length: 10 }, async () => { while (!stop) seen.push((await w.a.admin('GET', '/students?page=1')).status) })
  for (let i = 0; i < 8; i++) {
    await new Promise((r) => setTimeout(r, 120))
    await w.db.query("select pg_terminate_backend(pid) from pg_stat_activity where usename = 'school_app' and datname = current_database() and application_name = '' and pid <> $1", [(await w.appDb.query('select pg_backend_pid() as p')).rows[0].p])
  }
  stop = true
  await Promise.all(busy)
  assert.ok(seen.every((s) => s === 200 || s === 503), `unexpected answers: ${[...new Set(seen)]}`)
  assert.equal((await w.a.admin('GET', '/students?page=1')).status, 200)
})

test('a stuck save of one school does not stop another school', async () => {
  const p = await person(w, w.a.admin, ['teacher'])
  await w.db.query('begin')
  await w.db.query('select id from schools where id = $1 for update', [w.a.id])
  const stuck = Array.from({ length: 12 }, () => w.a.admin('PUT', `/staff/${p.id}`, { firstName: 'Same', email: p.email, roles: ['teacher'] }))
  await new Promise((r) => setTimeout(r, 300))
  const t = Date.now()
  assert.equal((await w.b.admin('GET', '/staff')).status, 200)
  assert.ok(Date.now() - t < 3000, 'the other school had to wait')
  assert.ok((await Promise.all(stuck)).every((r) => r.status === 503 && r.body.code === 'BUSY'))
  await w.db.query('rollback')
})

test('characters and dates that the database cannot keep are refused, not a failure', async () => {
  assert.equal((await w.a.admin('GET', '/students?find=%00')).status, 400)
  const r = await fetch(`${w.base}/api/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ identifier: 'a\u0000b', password: 'x' }) })
  assert.ok(r.status < 500)
})

test('a one-time link works for one of several people who send it at once', async () => {
  const c = await classroom(w, w.a, 'LINK', ['Mia'])
  const { path } = await ok(w.a.admin('POST', `/students/${c.ids[0]}/link`))
  const [field] = (await (await fetch(`${w.base}/api${path.replace('/update/', '/update-link/')}`)).json()).fields.filter((f: any) => !f.options && f.type !== 'date')
  const send = () => fetch(`${w.base}/api${path.replace('/update/', '/update-link/')}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ values: { [field.key]: 'mia@test.test' } }) }).then((r) => r.status)
  assert.deepEqual((await Promise.all([send(), send(), send(), send()])).sort(), [204, 404, 404, 404])
})

test('the app’s database login cannot raise its own rights', async () => {
  const denied = (sql: string) => assert.rejects(w.appDb.query(sql), /permission denied/)
  await denied('update users set is_platform_owner = true')
  await denied('delete from migrations')
  await denied('create temporary table notifications (id int)')
  const open = (await w.db.query(`select proname from pg_proc where prosecdef and pronamespace = 'public'::regnamespace and not coalesce(array_to_string(proconfig, ','), '') like '%pg_temp%'`)).rows
  assert.deepEqual(open, [], 'end every "security definer" function with: set search_path = public, pg_temp')
  await w.db.query("update schools set is_on = false, pause_reason = 'other', paused_at = now() where id = $1", [w.b.id])
  await assert.rejects(w.appDb.query('select delete_school($1, (select id from users where is_platform_owner))', [w.b.id]), /only the platform owner/)
  await w.db.query('update schools set is_on = true, pause_reason = null, paused_at = null where id = $1', [w.b.id])
})

test('many people logging in at once do not hold up the files and connections of the others', async () => {
  let left = 40
  const all = Array.from({ length: left }, () => checkPassword(undefined, 'x').then(() => left--))
  await readFile(new URL(import.meta.url))
  assert.ok(left > 30, 'the file had to wait for the logins')
  await Promise.all(all)
  assert.equal(await checkPassword(await hashPassword('Right@123'), 'Right@123'), true)
})
