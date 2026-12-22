import assert from 'node:assert/strict'
import { after, before, describe, test } from 'node:test'
import { client, type Client } from '../demo.js'
import { ok, start, type World } from './setup.js'

let w: World
let visitor: Client
before(async () => { w = await start(); visitor = await client(w.base) })
after(() => w.stop())

let n = 0
const about = () => ({ name: 'Visitor', phone: `98000 ${String(++n).padStart(5, '0')}`, email: 'visitor@example.com', school: 'A school', city: 'A city' })
const firstTime = async () => { const { days } = await ok(visitor('GET', '/public/demo-times')); return { on: days[0].on as string, at: days[0].times[0] as string } }

describe('the public website', () => {
  test('shows working days from tomorrow, and no Sundays', async () => {
    const { days, today, minutes } = await ok(visitor('GET', '/public/demo-times'))
    assert.equal(minutes, 30)
    assert.ok(days.length > 30 && days.every((d: any) => d.on > today && new Date(d.on).getUTCDay() !== 0))
  })
  test('a demo time can be booked once, and is free again when cancelled', async () => {
    const time = await firstTime()
    const both = await Promise.all([visitor('POST', '/public/enquiries', { kind: 'demo', ...about(), ...time }), visitor('POST', '/public/enquiries', { kind: 'demo', ...about(), ...time })])
    assert.deepEqual(both.map((r) => r.status).toSorted(), [204, 409])
    assert.notDeepEqual(await firstTime(), time)
    const [booked] = await ok(w.owner('GET', '/platform/enquiries'))
    assert.deepEqual([booked.kind, booked.demo_on, booked.demo_at, booked.status], ['demo', time.on, time.at, 'new'])
    await ok(w.owner('PUT', `/platform/enquiries/${booked.id}`, { status: 'cancelled' }))
    assert.deepEqual(await firstTime(), time)
    // Someone else takes it, so the first booking cannot come back.
    await ok(visitor('POST', '/public/enquiries', { kind: 'demo', ...about(), ...time }))
    assert.equal((await w.owner('PUT', `/platform/enquiries/${booked.id}`, { status: 'new' })).status, 409)
  })
  test('only offered times can be booked', async () => {
    const { on } = await firstTime()
    for (const time of [{ on, at: '03:00' }, { on: '2020-01-06', at: '10:00' }]) assert.equal((await visitor('POST', '/public/enquiries', { kind: 'demo', ...about(), ...time })).status, 409)
    const r = await visitor('POST', '/public/enquiries', { kind: 'demo', name: 'Visitor', phone: '12345' })
    assert.equal(r.status, 400)
    assert.ok(r.body.fields.phone)
  })
  test('a message is saved, a program that fills the hidden box is ignored, and one number cannot flood', async () => {
    const send = (more: object) => visitor('POST', '/public/enquiries', { kind: 'message', name: 'Visitor', phone: '97000 00001', topic: 'support', message: 'Please call me.', ...more })
    const count = async () => (await ok(w.owner('GET', '/platform/enquiries'))).filter((x: any) => x.phone === '+919700000001').length
    await ok(send({ website: 'http://spam.example' }))
    assert.equal(await count(), 0)
    assert.equal((await send({ message: '' })).status, 400)
    const all = await Promise.all(Array.from({ length: 8 }, () => send({})))
    assert.equal(all.filter((r) => r.status === 204).length, 5)
    assert.equal(await count(), 5)
    const [one] = await ok(w.owner('GET', '/platform/enquiries'))
    await ok(w.owner('DELETE', `/platform/enquiries/${one.id}`))
    assert.equal((await w.owner('DELETE', `/platform/enquiries/${one.id}`)).status, 404)
  })
  test('schools and visitors cannot read what others sent', async () => {
    assert.equal((await visitor('GET', '/platform/enquiries')).status, 401)
    assert.equal((await w.a.admin('GET', '/platform/enquiries')).status, 403)
    await w.appDb.query(`select set_config('app.platform', 'off', false)`)
    assert.equal((await w.appDb.query('select 1 from enquiries')).rowCount, 0)
    await assert.rejects(w.appDb.query(`insert into enquiries (id, kind, name, phone, status) values (gen_random_uuid(), 'message', 'x', 'x', 'done')`), /row-level security/)
  })
})
