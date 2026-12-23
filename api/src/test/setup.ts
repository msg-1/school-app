import { randomBytes } from 'node:crypto'
import pg from 'pg'
import { addOwner, DEMO_PASSWORD, firstLogin, login, type Client } from '../demo.js'
import { migrate } from '../migrate.js'

/** This year ended yesterday, so the next one can start. */
export const endYear = (w: World, id: string) => w.db.query(`update academic_years set ends_on = (now() at time zone 'Asia/Kolkata')::date - 1 where school_id = $1 and status = 'current'`, [id])
/** Starts the real app on a new, empty database, with two schools. */
export async function start() {
  const server = process.env.TEST_DATABASE_URL ?? 'postgres://postgres:postgres@localhost:5432/postgres'
  const name = `school_test_${randomBytes(4).toString('hex')}`
  const main = new pg.Client({ connectionString: server })
  await main.connect()
  await main.query(`create database ${name}`)
  const url = new URL(server)
  url.pathname = `/${name}`
  const ownerUrl = url.href
  await migrate(ownerUrl, 'test')
  url.username = 'school_app'
  url.password = 'test'
  process.env.DATABASE_URL = url.href
  const { createApp } = await import('../app.js')
  const app = await createApp()
  await app.listen(0, '127.0.0.1')
  const base = await app.getUrl()
  const db = new pg.Client({ connectionString: ownerUrl })
  await db.connect()
  const appDb = new pg.Client({ connectionString: url.href })
  await appDb.connect()

  await addOwner(ownerUrl, 'owner@test.test')
  const owner = await login(base, 'owner@test.test', DEMO_PASSWORD)
  const school = async (label: string) => {
    const r = await ok(owner('POST', '/platform/schools', { name: `School ${label}`, pack: 'large', firstName: 'Admin', lastName: label, email: `admin.${label}@test.test` }))
    const admin = await firstLogin(base, `admin.${label}@test.test`, r.temporaryPassword)
    await ok(admin('PUT', '/structure/courses', { add: ['primary'] }))
    const structure = await ok(admin('GET', '/structure'))
    const [year] = await ok(admin('GET', '/years'))
    return { id: r.id as string, admin, year, classes: structure.courses[0].classes as any[], course: structure.courses[0] }
  }
  const a = await school('a')
  const b = await school('b')
  return {
    base, db, appDb, owner, a, b,
    async stop() {
      await app.close()
      await db.end()
      await appDb.end()
      await main.query(`drop database ${name} with (force)`)
      await main.end()
    },
  }
}
export type World = Awaited<ReturnType<typeof start>>

export async function ok(p: ReturnType<Client>) {
  const r = await p
  if (r.status >= 300) throw new Error(`${r.status} ${JSON.stringify(r.body)}`)
  return r.body
}

let n = 0
/** Adds a staff member who has already set their own password. */
export async function person(w: World, admin: Client, roles: string[]) {
  const email = `person${++n}@test.test`
  const r = await ok(admin('POST', '/staff', { firstName: `Person${n}`, email, roles }))
  return { id: r.id as string, email, as: await firstLogin(w.base, email, r.temporaryPassword) }
}

/** Makes someone a head beside the one a school has. Schools made before the rule of one head can have two. */
export const alsoHead = (w: World, id: string) => w.db.query(`insert into staff_roles select school_id, id, 'admin' from staff where id = $1 on conflict do nothing`, [id])

/** A section with a class teacher, its students, and one parent who has logged in. */
export async function classroom(w: World, school: World['a'], name: string, students: string[]) {
  const teacher = await person(w, school.admin, ['teacher'])
  const batch = await ok(school.admin('POST', '/batches', { name, standardId: school.classes[0].id, yearId: school.year.id, classTeacherId: teacher.id }))
  const phone = `9${String(++n).padStart(3, '0')}${Math.random().toString().slice(2, 8)}`
  const made = await ok(school.admin('POST', '/students/bulk', {
    batchId: batch.id, joinedOn: school.year.starts_on, rows: students.map((firstName, i) => ({ firstName, admissionNo: `${name}-${i + 1}`, phone: i ? '' : phone })),
  }))
  const parent = await firstLogin(w.base, phone, made.passwords[0].password)
  const list = (await ok(school.admin('GET', `/students?batch=${batch.id}`))).rows as { id: string; name: string }[]
  return { teacher, batchId: batch.id as string, phone, parent, ids: students.map((s) => list.find((x) => x.name === s)!.id) }
}
