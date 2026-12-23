// Guessing passwords, old temporary passwords, and the second login step of the platform owner.
import assert from 'node:assert/strict'
import { after, before, describe, test } from 'node:test'
import { codeAt, newSecret, stepOf } from '../common/totp.js'
import { client, DEMO_PASSWORD, login, type Client } from '../demo.js'
import { ok, person, start, type World } from './setup.js'

let w: World
before(async () => { w = await start() })
after(() => w.stop())
const code = async (p: ReturnType<Client>) => { const r = await p; return [r.status, r.body?.code] }
/** Someone at another internet address, as the HTTPS proxy reports it. */
const from = (ip: string) => async (identifier: string, password: string, more = {}) => {
  const r = await fetch(`${w.base}/api/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-forwarded-for': ip }, body: JSON.stringify({ identifier, password, ...more }) })
  return [r.status, r.status === 204 ? undefined : (await r.json()).code]
}

test('codes are the ones of the standard', () => {
  // RFC 6238, appendix B: the last six digits, for the secret "12345678901234567890".
  const secret = 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ'
  for (const [seconds, wanted] of [[59, '287082'], [1111111109, '081804'], [1111111111, '050471'], [1234567890, '005924'], [2000000000, '279037']] as const)
    assert.equal(codeAt(secret, Math.floor(seconds / 30)), wanted)
  const now = 1_800_000_000_000
  const at = now / 30_000
  assert.deepEqual([at, at - 1, at + 1, at - 2, at + 2].map((s) => stepOf(secret, codeAt(secret, s), 0, now)), [at, at - 1, at + 1, null, null])
  assert.equal(stepOf(secret, codeAt(secret, at), at, now), null, 'a used code')
  assert.match(newSecret(), /^[A-Z2-7]{32}$/)
})
test('the server says that it is up, and nothing else', async () => {
  const r = await (await client(w.base))('GET', '/health')
  assert.deepEqual([r.status, r.body], [200, { ok: true }])
})

describe('guessing', () => {
  test('a stranger elsewhere cannot lock someone out, but many addresses together are stopped', async () => {
    const p = await person(w, w.a.admin, ['driver'])
    const stranger = from('203.0.113.1')
    for (let i = 0; i < 5; i++) assert.deepEqual(await stranger(p.email, 'x'), [401, 'WRONG_LOGIN'])
    assert.deepEqual(await stranger(p.email, DEMO_PASSWORD), [429, 'TOO_MANY_TRIES'])
    assert.deepEqual(await from('203.0.113.2')(p.email, DEMO_PASSWORD), [204, undefined])
    for (let i = 0; i < 20; i++) await from(`203.0.113.${10 + i}`)(p.email, 'x')
    assert.deepEqual(await from('203.0.113.99')(p.email, DEMO_PASSWORD), [429, 'TOO_MANY_TRIES'])
  })
  test('one address cannot try many names', async () => {
    const one = from('198.51.100.7')
    for (let i = 0; i < 60; i++) assert.equal((await one(`guess${i}@test.test`, 'x'))[0], 401)
    assert.deepEqual(await one('guess@test.test', 'x'), [429, 'TOO_MANY_TRIES'])
    assert.equal((await from('198.51.100.8')('guess@test.test', 'x'))[0], 401)
  })
  test('the current password cannot be guessed on a computer left open', async () => {
    const p = await person(w, w.a.admin, ['driver'])
    for (let i = 0; i < 5; i++) assert.deepEqual(await code(p.as('POST', '/auth/change-password', { current: `x${i}`, next: 'Another@1234' })), [400, 'WRONG_PASSWORD'])
    assert.deepEqual(await code(p.as('POST', '/auth/change-password', { current: DEMO_PASSWORD, next: 'Another@1234' })), [429, 'TOO_MANY_TRIES'])
  })
  test('a temporary password stops after 30 days, one chosen by the person does not', async () => {
    const r = await ok(w.a.admin('POST', '/staff', { firstName: 'Late', email: 'late@test.test', roles: ['driver'] }))
    const later = (days = 31) => w.db.query(`update users set temporary_since = temporary_since - $1 * interval '1 day' where email = 'late@test.test'`, [days])
    const c = await client(w.base)
    await later(29)
    await login(w.base, 'late@test.test', r.temporaryPassword)
    await later(2)
    assert.deepEqual(await code(c('POST', '/auth/login', { identifier: 'late@test.test', password: r.temporaryPassword })), [401, 'TEMPORARY_OLD'])
    const again = await ok(w.a.admin('POST', `/staff/${r.id}/reset-password`))
    const late = await login(w.base, 'late@test.test', again.temporaryPassword)
    await ok(late('POST', '/auth/change-password', { current: again.temporaryPassword, next: DEMO_PASSWORD }))
    await later()
    await login(w.base, 'late@test.test', DEMO_PASSWORD)
  })
})

test('the second login step of the platform owner', async () => {
  const me = { identifier: 'owner@test.test', password: DEMO_PASSWORD }
  const other = await login(w.base, me.identifier, me.password)
  const now = () => Math.floor(Date.now() / 30_000)
  assert.deepEqual(await code(w.owner('POST', '/auth/second-step', { password: 'wrong' })), [400, 'WRONG_PASSWORD'])
  const { secret, link } = await ok(w.owner('POST', '/auth/second-step', { password: me.password }))
  assert.ok(link.startsWith('otpauth://totp/') && link.includes(secret))
  assert.equal((await ok(w.owner('GET', '/auth/me'))).secondStep, false, 'off until a code came back')
  const wrong = codeAt(secret, now() + 50)
  assert.deepEqual(await code(w.owner('POST', '/auth/second-step/confirm', { secret, code: wrong, password: me.password })), [400, 'WRONG_CODE'])
  const first = codeAt(secret, now() - 1)
  await ok(w.owner('POST', '/auth/second-step/confirm', { secret, code: first, password: me.password }))
  assert.equal((await ok(w.owner('GET', '/auth/me'))).secondStep, true)
  assert.equal((await other('GET', '/auth/me')).status, 401, 'other computers are logged out')
  assert.deepEqual(await code(w.owner('POST', '/auth/second-step/confirm', { secret: newSecret(), code: wrong, password: me.password })), [400, 'WRONG_CODE'])

  const c = await client(w.base)
  const enter = (more: object) => code(c('POST', '/auth/login', { ...me, ...more }))
  assert.deepEqual(await enter({ password: 'wrong' }), [401, 'WRONG_LOGIN'], 'a wrong password does not tell that there is a second step')
  assert.deepEqual(await enter({}), [401, 'CODE_NEEDED'])
  assert.deepEqual(await enter({ code: first }), [401, 'WRONG_CODE'], 'the code of the setup was used')
  const good = codeAt(secret, now())
  const both = await Promise.all([enter({ code: good }), enter({ code: good })])
  assert.deepEqual(both.map((x) => x[0]).sort(), [204, 401], 'a code works once')
  assert.ok(!JSON.stringify(await ok(c('GET', '/auth/me'))).includes(secret))
  assert.deepEqual((await w.db.query('select 1 from audit_log where before::text like $1 or after::text like $1', [`%${secret}%`])).rows, [])

  assert.deepEqual(await code(c('DELETE', '/auth/second-step', { password: me.password, code: good })), [400, 'WRONG_CODE'])
  await ok(c('DELETE', '/auth/second-step', { password: me.password, code: codeAt(secret, now() + 1) }))
  await login(w.base, me.identifier, me.password)
})
