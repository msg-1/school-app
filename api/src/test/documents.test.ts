// Documents in the diary, payslips, and the personal details that only the class teacher and the office see.
import assert from 'node:assert/strict'
import { after, before, describe, test } from 'node:test'
import { type Client, DEMO_PASSWORD, login } from '../demo.js'
import { kindOf, safeName } from '../diary/files.js'
import { classroom, ok, person, start, type World } from './setup.js'

let w: World
let head: Client
before(async () => { w = await start(); head = w.a.admin })
after(() => w.stop())

const PDF = Buffer.from('%PDF-1.4\nhello')
const cookies = new Map<string, string>()
/** The cookie of someone, for requests that are not JSON. */
async function cookie(name: string) {
  if (!cookies.has(name)) cookies.set(name, (await fetch(`${w.base}/api/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ identifier: name, password: DEMO_PASSWORD }) })).headers.getSetCookie()[0]!.split(';')[0]!)
  return cookies.get(name)!
}
const send = async (login: string, data: Buffer, name = 'Notes.pdf', type = 'application/octet-stream') => {
  const r = await fetch(`${w.base}/api/diary/files?name=${encodeURIComponent(name)}`, { method: 'POST', headers: { cookie: await cookie(login), 'content-type': type }, body: new Uint8Array(data) })
  return { status: r.status, body: (await r.json()) as any }
}
const get = async (login: string, path: string) => { const r = await fetch(`${w.base}/api${path}`, { headers: { cookie: await cookie(login) } }); return { status: r.status, headers: r.headers, data: Buffer.from(await r.arrayBuffer()) } }

describe('documents in the diary', () => {
  test('what a file really is counts, not its name', () => {
    const zip = (inside: string) => Buffer.from(`PK\x03\x04 [Content_Types].xml ${inside}`, 'latin1')
    assert.equal(kindOf('photo.exe', PDF)?.ends, 'pdf')
    assert.equal(kindOf('a.docx', zip('word/document.xml'))?.ends, 'docx')
    for (const [name, data] of [['a.pdf', Buffer.from('MZ program')], ['a.html', Buffer.from('<script>')], ['a.svg', Buffer.from('<svg onload=x>')], ['a.docx', zip('xl/x')], ['a.docx', zip('word/vbaProject.bin')], ['a.zip', zip('word/')], ['a.constructor', zip('word/')]] as const) assert.equal(kindOf(name, data), null, name)
    assert.equal(safeName('../../etc/"pass\r\nwd".html', 'pdf'), 'etc pass wd.pdf'.replace('etc', '.. .. etc'))
    assert.equal(safeName('.pdf', 'pdf'), 'Document.pdf')
    assert.equal(safeName('హోంవర్క్.pdf', 'pdf'), 'హోంవర్క్.pdf')
  })
  test('a teacher sends one, and only those who may read the message can open it', async () => {
    const [c, other] = [await classroom(w, w.a, 'Docs', ['Asha', 'Bina']), await classroom(w, w.a, 'Else', ['Chitra'])]
    const maths = await person(w, head, ['teacher'])
    const [subject] = (await ok(head('GET', `/batches/${c.batchId}`))).subjectList
    await ok(head('PUT', `/batches/${c.batchId}/subjects/${subject.id}`, { teacherId: maths.id }))
    const [asha, bina] = c.ids as [string, string]
    const T = c.teacher.email
    const up = await send(T, PDF, 'Homework 1.pdf')
    assert.deepEqual([up.status, up.body.name, up.body.type, up.body.size], [201, 'Homework 1.pdf', 'application/pdf', PDF.length])
    // Not sent yet: nobody opens it, and nobody else can send it.
    assert.equal((await get(T, `/diary/files/${up.body.id}?batch=${c.batchId}`)).status, 404)
    assert.equal((await maths.as('POST', '/diary', { batchId: c.batchId, body: '', files: [up.body.id] })).status, 409)
    assert.equal((await c.teacher.as('POST', '/diary', { batchId: c.batchId, body: '' })).status, 400)
    await ok(c.teacher.as('POST', '/diary', { batchId: c.batchId, body: '', files: [up.body.id] }))
    assert.equal((await c.teacher.as('POST', '/diary', { batchId: c.batchId, body: 'again', files: [up.body.id] })).status, 409, 'a sent document stays with its message')
    const [m] = await ok(c.parent('GET', `/my/${asha}/diary`))
    assert.deepEqual([m.body, m.files.map((f: any) => f.name)], ['', ['Homework 1.pdf']])
    assert.ok((await ok(c.parent('GET', '/notifications'))).some((n: any) => n.body.endsWith('Homework 1.pdf')))
    const file = up.body.id
    const r = await get(c.phone, `/my/${asha}/diary/files/${file}`)
    assert.deepEqual([r.status, r.headers.get('content-type'), r.data.equals(PDF), r.headers.get('x-content-type-options')], [200, 'application/pdf', true, 'nosniff'])
    assert.match(r.headers.get('content-disposition')!, /^inline; filename="Homework 1\.pdf"/)
    assert.equal((await get(maths.email, `/diary/files/${file}?batch=${c.batchId}`)).status, 200)
    for (const [who, path] of [[other.phone, `/my/${other.ids[0]}/diary/files/${file}`], [other.phone, `/my/${asha}/diary/files/${file}`], [other.teacher.email, `/diary/files/${file}?batch=${c.batchId}`], [other.teacher.email, `/diary/files/${file}`], [other.teacher.email, `/diary/files/${file}?student=${other.ids[0]}`], ['admin.b@test.test', `/diary/files/${file}?batch=${c.batchId}`]] as const)
      assert.equal((await get(who, path)).status, 404, `${who} ${path}`)

    // A note for one parent, which the subject teacher does not see until it is shown to them.
    const note = (await send(T, PDF, 'Letter.pdf')).body.id
    const { id } = await ok(c.teacher.as('POST', '/diary', { studentId: asha, body: 'Please read', files: [note] }))
    assert.equal((await get(c.phone, `/my/${asha}/diary/files/${note}`)).status, 200)
    assert.equal((await get(c.phone, `/my/${bina}/diary/files/${note}`)).status, 404)
    assert.equal((await get(maths.email, `/diary/files/${note}?student=${asha}`)).status, 404)
    await ok(c.teacher.as('POST', `/diary/${id}/share`, { on: true }))
    assert.equal((await get(maths.email, `/diary/files/${note}?student=${asha}`)).status, 200)
    // It goes with its message.
    const mine = await login(w.base, 'owner@test.test', DEMO_PASSWORD)
    await ok(mine('POST', `/platform/schools/${w.a.id}/open`))
    await ok(mine('DELETE', `/platform/messages/${id}`))
    assert.equal((await w.db.query('select 1 from diary_files where id = $1', [note])).rowCount, 0)
  })
  test('too large, the wrong kind, or from a parent is refused', async () => {
    const c = await classroom(w, w.a, 'Refuse', ['Dev'])
    assert.equal((await send(c.teacher.email, Buffer.concat([PDF, Buffer.alloc(5 * 1024 * 1024)]))).status, 413)
    assert.equal((await send(c.teacher.email, Buffer.from('<html>'), 'a.pdf')).status, 400)
    assert.equal((await send(c.teacher.email, PDF, 'a.pdf', 'text/plain')).status, 400)
    assert.equal((await send(c.phone, PDF)).status, 403)
  })
  test('the database itself keeps a sent document as it is', async () => {
    const q = async (sql: string) => { await w.appDb.query('begin'); try { await w.appDb.query(`select set_config('app.school_id', $1, true)`, [w.a.id]); return (await w.appDb.query(sql)).rowCount } finally { await w.appDb.query('rollback') } }
    assert.ok((await q('select 1 from diary_files'))! > 0)
    assert.equal(await q('delete from diary_files where message_id is not null'), 0)
    assert.equal(await q('update diary_files set message_id = null where message_id is not null'), 0)
    await assert.rejects(q(`update diary_files set name = 'x'`), /permission denied/)
  })
})

describe('payslips', () => {
  const pay = (more: object) => ({ mode: 'bank', paidOn: new Date(Date.now() + 5.5 * 3_600_000).toISOString().slice(0, 10), requestKey: crypto.randomUUID(), ...more })
  const month = new Date(Date.now() + 5.5 * 3_600_000).toISOString().slice(0, 7)
  test('the parts must make the amount, and the person sees their own payslip and nobody else’s', async () => {
    const [t, d, clerk] = [await person(w, head, ['teacher']), await person(w, head, ['driver']), await person(w, head, ['accountant'])]
    const parts = { earnings: [{ name: 'Basic pay', amountPaise: 2000000 }, { name: 'House rent allowance', amountPaise: 500000 }], deductions: [{ name: 'Provident fund', amountPaise: 240000 }] }
    assert.equal((await clerk.as('POST', '/accounts/salaries', pay({ staffId: t.id, month, amountPaise: 2500000, parts }))).status, 400)
    await ok(clerk.as('POST', '/accounts/salaries', pay({ staffId: t.id, month, amountPaise: 2260000, parts })))
    const second = await ok(clerk.as('POST', '/accounts/salaries', pay({ staffId: t.id, month, amountPaise: 100000 })))
    await ok(clerk.as('POST', '/accounts/salaries', pay({ staffId: d.id, month, amountPaise: 1500000 })))
    const p = await ok(t.as('GET', `/payslips/${month}`))
    assert.deepEqual([p.earnings, p.deductions, p.netPaise, p.payments.length], [[...parts.earnings, { name: 'Salary', amountPaise: 100000 }], parts.deductions, 2360000, 2])
    assert.ok(!('user_id' in p.staff))
    assert.deepEqual(await ok(t.as('GET', '/payslips')), [{ month, netPaise: 2360000, paidOn: p.payments[0].paidOn }])
    assert.equal((await ok(d.as('GET', `/payslips/${month}`))).netPaise, 1500000)
    assert.deepEqual(await ok(clerk.as('GET', `/accounts/payslips/${t.id}?month=${month}`)), p)
    assert.equal((await t.as('GET', `/accounts/payslips/${d.id}?month=${month}`)).status, 403)
    assert.equal((await clerk.as('GET', `/payslips/${month}`)).status, 404, 'nothing was paid to the clerk')
    assert.equal((await w.b.admin('GET', `/accounts/payslips/${t.id}?month=${month}`)).status, 404)
    assert.ok((await ok(t.as('GET', '/notifications'))).some((n: any) => n.link === `/payslips/${month}`))
    // A cancelled payment leaves the payslip.
    await ok(head('POST', `/accounts/expenses/${second.id}/reverse`, { reason: 'Twice' }))
    assert.equal((await ok(t.as('GET', `/payslips/${month}`))).netPaise, 2260000)
    // The next month starts from the same parts.
    const list = await ok(clerk.as('GET', `/accounts/salaries?month=${new Date(Date.parse(`${month}-01`) + 40 * 86_400_000).toISOString().slice(0, 7)}`))
    assert.deepEqual(list.find((x: any) => x.id === t.id).last_parts, parts)
  })
  test('parents have none', async () => {
    const c = await classroom(w, w.a, 'NoPay', ['Esha'])
    assert.deepEqual([(await c.parent('GET', '/payslips')).status, (await c.parent('GET', `/payslips/${month}`)).status], [403, 403])
  })
})

test('a subject teacher sees who is in the section, and nothing personal', async () => {
  const c = await classroom(w, w.a, 'Hidden', ['Farah'])
  const maths = await person(w, head, ['teacher'])
  const [subject] = (await ok(head('GET', `/batches/${c.batchId}`))).subjectList
  await ok(head('PUT', `/batches/${c.batchId}/subjects/${subject.id}`, { teacherId: maths.id }))
  const id = c.ids[0]!
  const all = await ok(head('GET', `/students/${id}`))
  await ok(head('PUT', `/students/${id}`, { firstName: 'Farah', lastName: 'K', admissionNo: all.admission_no, joinedOn: all.joined_on, phone: c.phone, email: 'secret@home.test', address: 'SECRET STREET', details: { ...all.details, fatherName: 'SECRET FATHER', dateOfBirth: '2015-05-05' } }))
  const digits = c.phone.replace(/^\+91/, '')
  const s = await ok(maths.as('GET', `/students/${id}`))
  assert.deepEqual([s.first_name, s.limited, 'phone' in s, 'details' in s, 'address' in s, 'parent' in s, 'login' in s], ['Farah', true, false, false, false, false, false])
  const list = async (as: Client, q = '') => (await ok(as('GET', `/students?${q}`))).rows
  assert.deepEqual((await list(maths.as)).map((r: any) => [r.name, r.phone]), [['Farah K', null]])
  assert.equal((await list(maths.as, `find=${digits}`)).length, 0, 'a phone number cannot be tried out either')
  const saved = async (login: string) => (await get(login, '/students/export')).data.toString()
  assert.ok(!/SECRET|secret|Farah/.test(await saved(maths.email)))
  // The class teacher and the office as before.
  for (const as of [c.teacher.as, head]) { const x = await ok(as('GET', `/students/${id}`)); assert.deepEqual([x.address, x.details.fatherName], ['SECRET STREET', 'SECRET FATHER']) }
  assert.match(await saved(c.teacher.email), /SECRET STREET/)
  assert.equal((await list(c.teacher.as, `find=${digits}`)).length, 1)
})
