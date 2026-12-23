import assert from 'node:assert/strict'
import { after, before, describe, test } from 'node:test'
import type { Client } from '../demo.js'
import { examPercent, gradeOf, judge, line, ranks, whole, yearPercent } from '../exams/marks.js'
import { RULE_KEYS, rulesOf, SETTINGS } from '../settings/registry.js'
import { subject, TEMPLATES } from '../academics/templates.js'
import { classroom, ok, person, start, type World } from './setup.js'

let w: World
let admin: Client
let today: string
let english: string
let maths: string
let hindi: string
before(async () => {
  w = await start()
  admin = w.a.admin
  today = (await w.db.query(`select (now() at time zone 'Asia/Kolkata')::date as d`)).rows[0].d
  const id = (n: string) => w.a.classes[0].subjects.find((s: any) => s.name === n).id
  ;[english, maths, hindi] = [id('English'), id('Mathematics'), id('Hindi')]
})
after(() => w.stop())
const code = async (p: ReturnType<Client>) => { const r = await p; return [r.status, r.body?.code] }
const shift = (d: string, n: number) => new Date(Date.parse(d) + n * 86_400_000).toISOString().slice(0, 10)
const teach = (batchId: string, subjectId: string, teacherId: string | null) => ok(admin('PUT', `/batches/${batchId}/subjects/${subjectId}`, { teacherId }))

describe('the sums, checked by hand', () => {
  const bands = SETTINGS.grades.start as { name: string; from: number }[]
  const p = { subjectId: 's', examId: 'e', theoryMax: 80, internalMax: 20 }
  const m = (theory: number, internal: number, status: any = 'present') => ({ theory, internal, status })
  test('grades at every edge', () => {
    assert.deepEqual([100, 91, 90.5, 90.49, 81, 80, 33, 32.5, 32.4, 0].map((x) => gradeOf(x, bands)), ['A1', 'A1', 'A1', 'A2', 'A2', 'B1', 'D', 'D', 'E', 'E'])
  })
  test('one exam: absent is zero, excused does not count', () => {
    const lines = [line(p, m(60.5, 18)), line({ ...p, theoryMax: 50, internalMax: 0 }, m(40, 0)), line(p, m(0, 0, 'absent')), line(p, m(0, 0, 'excused'))]
    assert.deepEqual(lines.map((l) => l && [l.total, l.max]), [[78.5, 100], [40, 50], [0, 100], null])
    // 118.5 out of 250 is 47.4%.
    assert.equal(examPercent(lines.filter((l) => l !== null))!.toFixed(6), '47.400000')
    assert.equal(examPercent([]), null)
  })
  test('the year: shares, and an excused exam', () => {
    // 20% of 70 + 80% of 85 = 14 + 68 = 82.
    assert.equal(yearPercent([{ weight: 20, percent: 70 }, { weight: 80, percent: 85 }]), 82)
    // Excused from the 50% exam: (20 × 70 + 30 × 80) ÷ 50 = 76.
    assert.equal(yearPercent([{ weight: 20, percent: 70 }, { weight: 30, percent: 80 }]), 76)
    assert.equal(yearPercent([]), null)
  })
  test('ranks share a place', () => assert.deepEqual(ranks([80, 90, null, 80, 70]), [2, 1, null, 2, 4]))
})

const q = (body: string, answer = 0, marks = 1) => ({ body, options: ['Right', 'Wrong', 'Also wrong'], answer, marks })
async function bank(subjectId: string, title: string, list: any[]) {
  const c = await ok(admin('POST', `/syllabus/${subjectId}/chapters`, { title }))
  await ok(admin('POST', `/syllabus/chapters/${c.id}/questions`, { questions: list }))
  const chapter = (await ok(admin('GET', `/syllabus/${subjectId}`))).chapters.find((x: any) => x.id === c.id)
  return { id: c.id as string, questions: chapter.questions as any[], ids: chapter.questions.map((x: any) => x.id) as string[] }
}

describe('syllabus and tests', () => {
  test('teachers change only the subjects they teach', async () => {
    const c = await classroom(w, w.a, 'S1', ['An'])
    const t = c.teacher.as
    assert.deepEqual(await ok(t('GET', '/syllabus')), [])
    await teach(c.batchId, english, c.teacher.id)
    assert.deepEqual((await ok(t('GET', '/syllabus'))).map((s: any) => s.name), ['English'])
    const ch = await ok(t('POST', `/syllabus/${english}/chapters`, { title: 'Nouns S1' }))
    await ok(t('POST', `/syllabus/chapters/${ch.id}/questions`, { questions: [q('A noun is?')] }))
    assert.equal((await t('POST', `/syllabus/${maths}/chapters`, { title: 'Sums' })).status, 404)
    const other = await bank(maths, 'Sums S1', [q('1+1?')])
    for (const [m, path, body] of [['PUT', `/syllabus/questions/${other.ids[0]}`, q('x')], ['DELETE', `/syllabus/questions/${other.ids[0]}`], ['PUT', `/syllabus/chapters/${other.id}`, { title: 'x' }], ['GET', `/syllabus/${maths}`]] as const)
      assert.equal((await t(m, path, body)).status, 404, path)
    assert.deepEqual(await code(admin('DELETE', `/syllabus/chapters/${other.id}`)), [409, 'IN_USE'])
    assert.equal((await admin('POST', `/syllabus/chapters/${other.id}/questions`, { questions: [{ ...q('x'), answer: 3 }] })).status, 400)
    assert.equal((await admin('POST', `/syllabus/chapters/${other.id}/questions`, { questions: [{ ...q('x'), options: ['a', 'A'] }] })).status, 400)
  })
  test('a test from start to finish', async () => {
    const c = await classroom(w, w.a, 'T1', ['Bo', 'Ce'])
    const [bo, ce] = c.ids as [string, string]
    await teach(c.batchId, english, c.teacher.id)
    const t = c.teacher.as
    const b = await bank(english, 'Verbs T1', [q('One', 0, 2), q('Two', 1, 3), q('Three', 2, 5)])
    const body = { subjectId: english, batchIds: [c.batchId], title: 'Verbs quiz', lastDate: today, questionIds: [b.ids[2], b.ids[0], b.ids[1]] }
    assert.equal((await t('POST', '/tests', { ...body, lastDate: shift(today, -1) })).status, 400)
    const { ids: [id] } = await ok(t('POST', '/tests', body))
    assert.match((await ok(c.parent('GET', '/notifications')))[0].body, /New English test for Bo: Verbs quiz/)
    // Changing the bank afterwards does not change the test.
    await ok(t('PUT', `/syllabus/questions/${b.ids[0]}`, q('Changed', 2, 50)))
    const paper = await ok(c.parent('GET', `/my/${bo}/tests/${id}`))
    assert.deepEqual(paper.questions.map((x: any) => [x.body, x.marks]), [['Three', 5], ['One', 2], ['Two', 3]])
    assert.ok(!JSON.stringify(paper).includes('"answer"'), 'the key must stay hidden')
    assert.ok(!JSON.stringify(await ok(c.parent('GET', `/my/${bo}/tests`))).includes('"answer"'))
    assert.deepEqual(await code(c.parent('POST', `/my/${bo}/tests/${id}`, { answers: [2, 0] })), [409, 'LIST_CHANGED'])
    const tries = await Promise.all([[2, 0, null], [2, 0, 1]].map((answers) => c.parent('POST', `/my/${bo}/tests/${id}`, { answers })))
    assert.deepEqual(tries.map((r) => r.status).sort(), [204, 409])
    const first = tries[0]!.status === 204
    const mine = await ok(c.parent('GET', `/my/${bo}/tests/${id}`))
    assert.equal(mine.score, first ? 7 : 10)
    assert.ok(!JSON.stringify(mine).includes('"answer"'), 'still hidden until the last day is over')
    assert.equal((await c.parent('GET', `/my/${ce}/tests/${id}`)).status, 404)
    const r = await ok(t('GET', `/tests/${id}`))
    assert.deepEqual([r.submitted, r.students.length, r.average, r.students.map((s: any) => s.score)], [1, 2, first ? 7 : 10, [first ? 7 : 10, null]])
    // The key for "One" was wrong: everyone's score follows.
    await ok(t('PUT', `/tests/${id}/answers/1`, { answer: 1 }))
    assert.equal((await ok(t('GET', `/tests/${id}`))).average, first ? 5 : 8)
    assert.deepEqual(await code(t('DELETE', `/tests/${id}`)), [409, 'IN_USE'])
    await w.db.query('update tests set last_date = $2 where id = $1', [id, shift(today, -1)])
    assert.equal((await ok(c.parent('GET', `/my/${bo}/tests/${id}`))).questions[0].answer, 2)
    assert.deepEqual(await code(t('PUT', `/tests/${id}`, { title: 'x', lastDate: today })), [409, 'TEST_OVER'])
  })
  test('late, removed, and other people’s tests', async () => {
    const c = await classroom(w, w.a, 'T2', ['Di'])
    const other = await person(w, admin, ['teacher'])
    await teach(c.batchId, english, c.teacher.id)
    const b = await bank(english, 'Late T2', [q('One')])
    const body = { subjectId: english, batchIds: [c.batchId], title: 'Quiz', lastDate: today, questionIds: b.ids }
    assert.equal((await other.as('POST', '/tests', body)).status, 403)
    const { ids: [id] } = await ok(admin('POST', '/tests', body))
    for (const [m, path] of [['GET', ''], ['DELETE', '']] as const) assert.equal((await other.as(m, `/tests/${id}${path}`)).status, 404)
    assert.equal((await w.b.admin('GET', `/tests/${id}`)).status, 404)
    await w.db.query('update tests set last_date = $2 where id = $1', [id, shift(today, -1)])
    assert.deepEqual(await code(c.parent('POST', `/my/${c.ids[0]}/tests/${id}`, { answers: [0] })), [409, 'TEST_OVER'])
    await ok(admin('DELETE', `/tests/${id}`))
    assert.deepEqual(await ok(c.parent('GET', '/notifications')), [])
  })
  test('an elective test reaches only those who take it', async () => {
    const c = await classroom(w, w.a, 'T3', ['Ed', 'Fi'])
    await ok(admin('PUT', `/students/electives/${c.batchId}`, { choices: [{ studentId: c.ids[1], subjectIds: [hindi] }] }))
    const b = await bank(hindi, 'Swar T3', [q('One')])
    const { ids: [id] } = await ok(admin('POST', '/tests', { subjectId: hindi, batchIds: [c.batchId], title: 'Quiz', lastDate: today, questionIds: b.ids }))
    assert.deepEqual((await ok(admin('GET', `/tests/${id}`))).students.map((s: any) => s.name), ['Fi'])
    assert.equal((await c.parent('GET', `/my/${c.ids[0]}/tests/${id}`)).status, 404)
  })
})

describe('the rules of each board', () => {
  type Marks = Record<string, [number, number]>
  /** A card from the ready-made subjects of a class. Subjects not named are not taken. */
  const card = (key: string, name: string, marks: Marks) => {
    const list = TEMPLATES.find((t) => t.key === key)!.classes.find((c) => c.name === name)!.subjects.map(subject)
    const keys = RULE_KEYS[rulesOf(key)]
    const scored = Object.entries(marks).map(([n, [theory, internal]]) => {
      const j = list.find((x) => x.name === n)!
      const [t, i] = [j.theoryMax ?? 80, j.internalMax ?? 20]
      return { name: n, percent: ((theory + internal) / (t + i)) * 100, theory: (theory / t) * 100, internal: (internal / i) * 100, total: theory + internal, max: t + i, own: j.pass, passOn: j.passOn, gradeOnly: j.gradeOnly, partOf: j.partOf }
    })
    const r = judge(scored, SETTINGS[keys.grades].start as any, SETTINGS[keys.pass].start as number, 'need' in keys)
    return { pass: r.pass, grades: Object.fromEntries(scored.map((s, i) => [s.name, r.lines[i]!.grade])), joined: r.joined.map((u) => [u.name, whole(u.percent), u.pass]), percent: r.percent && whole(r.percent.exam) }
  }
  const good: Marks = { English: [60, 15], Mathematics: [60, 15], Science: [60, 15], 'Social Science': [60, 15], 'Hindi': [60, 15] }

  test('which rules a class follows', () => {
    assert.deepEqual(Object.fromEntries(TEMPLATES.map((t) => [t.key, rulesOf(t.key)]).filter(([, x]) => x !== 'main')), {
      'icse-secondary': 'icse', 'isc-science': 'isc', 'isc-commerce': 'isc', 'isc-humanities': 'isc', 'state-pre-primary': 'state', 'state-primary': 'state', 'state-middle': 'state', 'state-secondary': 'state', 'state-mpc': 'inter', 'state-bipc': 'inter', 'state-mec': 'inter', 'state-cec': 'inter',
    })
    assert.equal(rulesOf(null), 'main')
  })
  test('CBSE Class 9: theory and internal each, and grade-only subjects count for nothing', () => {
    assert.equal(card('secondary', 'Class 9', good).pass, true)
    assert.equal(card('secondary', 'Class 9', { ...good, Science: [25, 20] }).pass, false, '45 in all, but 25 of 80 in theory')
    const r = card('secondary', 'Class 9', { ...good, 'Art Education': [10, 5], 'Third language: Telugu': [75, 20] })
    assert.deepEqual([r.pass, r.percent, r.grades['Art Education'], r.grades['Third language: Telugu']], [true, 75, 'E', 'A1'])
  })
  test('CBSE Class 10: 24 of 80 with 9 of 20 passes', () => {
    assert.deepEqual([card('secondary', 'Class 10', { ...good, Science: [24, 9] }).pass, card('secondary', 'Class 10', { ...good, Science: [24, 8] }).pass], [true, false])
  })
  test('CBSE Class 12: a practical must be passed by itself', () => {
    assert.deepEqual([card('science', 'Class 12', { English: [60, 15], Physics: [23, 30] }).pass, card('science', 'Class 12', { English: [60, 15], Physics: [22, 30] }).pass, card('science', 'Class 12', { English: [20, 20] }).pass], [true, false, true])
  })
  test('ICSE: papers of one subject count together, and five subjects with English are enough', () => {
    const icse: Marks = { 'English Language': [20, 10], 'Literature in English': [50, 10], Hindi: [50, 10], 'History and Civics': [50, 10], Geography: [50, 10], Mathematics: [50, 10], Physics: [10, 10], Chemistry: [50, 10], Biology: [50, 10], 'Computer Applications': [25, 25] }
    const r = card('icse-secondary', 'Class 10', icse)
    assert.deepEqual(r.joined, [['English', 45, true], ['History, Civics and Geography', 60, true], ['Science', 47, true]])
    assert.equal(r.pass, true)
    // Six subjects: one may fail, two may not, and English never.
    assert.equal(card('icse-secondary', 'Class 10', { ...icse, Mathematics: [5, 5] }).pass, true)
    assert.equal(card('icse-secondary', 'Class 10', { ...icse, Mathematics: [5, 5], Hindi: [5, 5] }).pass, false)
    assert.equal(card('icse-secondary', 'Class 10', { ...icse, 'Literature in English': [5, 5] }).pass, false)
    // (45 + 60 + 60 + 60 + 46.7 + 50) / 6: Science counts once.
    assert.equal(r.percent, 54)
  })
  test('ISC passes at 35', () => {
    assert.deepEqual([card('isc-science', 'Class 12', { English: [30, 5] }).pass, card('isc-science', 'Class 12', { English: [29, 5] }).pass], [true, false])
  })
  test('SSC Class 10: 28 of 80 passes without internals, and the second language at 16', () => {
    const ssc: Marks = { Telugu: [28, 0], Hindi: [16, 0], English: [28, 0] }
    const r = card('state-secondary', 'Class 10', ssc)
    assert.deepEqual([r.pass, r.grades], [true, { Telugu: 'D', Hindi: 'D', English: 'D' }])
    assert.equal(card('state-secondary', 'Class 10', { ...ssc, Hindi: [15, 20] }).pass, false)
    assert.equal(card('state-secondary', 'Class 10', { ...ssc, English: [27, 20] }).pass, false)
  })
  test('Intermediate has its own grades', () => {
    assert.deepEqual([75, 74, 50, 35, 34].map((x) => gradeOf(x, SETTINGS.gradesInter.start as any)), ['A', 'B', 'C', 'D', 'Fail'])
  })
  test('nothing to judge is neither a pass nor a fail', () => {
    assert.deepEqual([card('secondary', 'Class 9', {}).pass, card('secondary', 'Class 9', { 'Art Education': [60, 15] }).percent], [null, null])
  })
})

describe('exams and report cards', () => {
  const mark = (studentId: string, theory: number, internal = 0, status = 'present') => ({ studentId, status, theory, internal })
  async function setup(name: string, students: string[], keep = [english, maths]) {
    const c = await classroom(w, w.a, name, students)
    const exam = async (title: string, weight: number) => {
      const { id } = await ok(admin('POST', '/exams', { name: `${title} ${name}`, weight, batchIds: [c.batchId], theoryMax: 80, internalMax: 20 }))
      const papers: Record<string, string> = {}
      for (const p of (await ok(admin('GET', `/exams/${id}`))).papers)
        if (keep.includes(p.subject_id)) papers[p.subject_id] = p.id
        else await ok(admin('DELETE', `/exams/papers/${p.id}`))
      return { id: id as string, papers }
    }
    return { ...c, exam }
  }
  const report = (batch: string, exam?: string) => ok(admin('GET', `/reports?batch=${batch}${exam ? `&exam=${exam}` : ''}`))

  test('marks, report cards and publishing', async () => {
    const c = await setup('E1', ['Gil', 'Hal', 'Ivy'])
    const [gil, hal, ivy] = c.ids as [string, string, string]
    const t = await person(w, admin, ['teacher'])
    await teach(c.batchId, english, t.id)
    const e = await c.exam('Half-yearly', 0)
    const eng = `/exams/papers/${e.papers[english]}/marks`
    const mat = `/exams/papers/${e.papers[maths]}/marks`
    // The subject teacher enters; the class teacher can look but not touch.
    await ok(t.as('PUT', eng, { marks: [mark(gil, 60.5, 18), mark(hal, 20, 5)] }))
    assert.deepEqual(await code(c.teacher.as('PUT', eng, { marks: [] })), [403, 'NOT_ALLOWED'])
    assert.equal((await t.as('GET', `/exams/papers/${e.papers[maths]}`)).status, 404)
    assert.equal((await t.as('GET', `/reports?batch=${c.batchId}&exam=${e.id}`)).status, 404)
    const high = await t.as('PUT', eng, { marks: [mark(gil, 81, 0)] })
    assert.deepEqual([high.status, high.body.fields[gil]], [400, 'The highest is 80.'])
    assert.equal((await t.as('PUT', eng, { marks: [mark(gil, 60.3, 0)] })).status, 400)
    await ok(admin('PUT', mat, { marks: [mark(gil, 70, 20), mark(hal, 0, 0, 'absent'), mark(ivy, 80, 20)] }))
    let r = await report(c.batchId, e.id)
    assert.deepEqual(r.rows.map((x: any) => x.missing), [[], [], ['English']])
    assert.deepEqual(await code(admin('POST', '/reports/publish', { batchId: c.batchId, examId: e.id })), [409, 'MARKS_MISSING'])
    await ok(t.as('PUT', eng, { marks: [mark(gil, 60.5, 18), mark(hal, 20, 5), mark(ivy, 0, 0, 'excused')] }))
    await ok(c.teacher.as('PUT', '/reports/remark', { batchId: c.batchId, examId: e.id, studentId: gil, remark: 'Good work' }))
    await ok(admin('PUT', '/settings/reportShows', { value: ['marks', 'remarks', 'rank'] }))
    r = await report(c.batchId, e.id)
    const cards = r.rows.map((x: any) => x.card)
    // Gil: 78.5 + 90 of 200 = 84.25%. Hal: 25 + absent of 200 = 12.5%. Ivy: 100 of 100.
    assert.deepEqual(cards.map((x: any) => [x.percent, x.grade, x.result, x.rank]), [['84.3', 'A2', 'Pass', 2], ['12.5', 'E', 'Needs improvement', 3], ['100', 'A1', 'Pass', 1]])
    assert.deepEqual(cards[0].subjects.map((s: any) => [s.name, ...s.cells, s.grade]), [['English', '60.5/80', '18/20', '78.5/100', 'B1'], ['Mathematics', '70/80', '20/20', '90/100', 'A2']])
    assert.deepEqual(cards[1].subjects[1].cells[0], 'Absent')
    assert.equal(cards[0].remark, 'Good work')

    assert.deepEqual(await ok(c.parent('GET', `/my/${gil}/reports`)), [])
    assert.deepEqual(await code(c.teacher.as('POST', '/reports/publish', { batchId: c.batchId, examId: e.id })), [403, 'NOT_ALLOWED'])
    await ok(admin('POST', '/reports/publish', { batchId: c.batchId, examId: e.id }))
    const [seen] = await ok(c.parent('GET', `/my/${gil}/reports`))
    assert.equal(seen.data.percent, '84.3')
    assert.equal((await c.parent('GET', `/my/${hal}/reports`)).status, 404)
    assert.match((await ok(c.parent('GET', '/notifications')))[0].body, /Gil’s report card is ready/)
    // Published: nothing about it can move, not even when the school changes its grades.
    assert.deepEqual(await code(t.as('PUT', eng, { marks: [] })), [409, 'PUBLISHED'])
    assert.deepEqual(await code(admin('PUT', '/reports/remark', { batchId: c.batchId, examId: e.id, studentId: gil, remark: 'x' })), [409, 'PUBLISHED'])
    await ok(admin('PUT', '/settings/grades', { value: [{ name: 'Pass', from: 10 }, { name: 'Fail', from: 0 }] }))
    assert.equal((await ok(c.parent('GET', `/my/${gil}/reports`)))[0].data.grade, 'A2')
    await ok(admin('POST', '/settings/grades/undo'))
    await ok(admin('POST', '/reports/withdraw', { batchId: c.batchId, examId: e.id, reason: 'Wrong marks' }))
    assert.deepEqual(await ok(c.parent('GET', `/my/${gil}/reports`)), [])
    await ok(t.as('PUT', eng, { marks: [mark(gil, 80, 20), mark(hal, 20, 5), mark(ivy, 0, 0, 'excused')] }))
    await ok(admin('POST', '/reports/publish', { batchId: c.batchId, examId: e.id }))
    assert.deepEqual((await ok(admin('GET', `/reports/students/${gil}`))).cards.map((x: any) => [x.data.percent, x.data.remark]), [['95', 'Good work']])
  })
  test('the year report needs 100%, and a student who joined late', async () => {
    const c = await setup('E2', ['Jen', 'Kay'])
    const [jen, kay] = c.ids as [string, string]
    const a = await c.exam('First', 20)
    assert.deepEqual(await code(admin('GET', `/reports?batch=${c.batchId}`)), [409, 'WEIGHTS'])
    assert.deepEqual(await code(admin('POST', '/exams', { name: 'Too much', weight: 81, batchIds: [c.batchId], theoryMax: 80, internalMax: 20 })), [400, 'WEIGHTS'])
    const b = await c.exam('Final', 80)
    const save = (p: string, list: any[]) => ok(admin('PUT', `/exams/papers/${p}/marks`, { marks: list }))
    // Jen: English 70 then 85, so 82. Maths 50 then 40, so 42. Average 62.
    await save(a.papers[english]!, [mark(jen, 60, 10), mark(kay, 0, 0, 'excused')])
    await save(a.papers[maths]!, [mark(jen, 40, 10), mark(kay, 0, 0, 'excused')])
    await save(b.papers[english]!, [mark(jen, 70, 15), mark(kay, 50, 10)])
    await save(b.papers[maths]!, [mark(jen, 30, 10), mark(kay, 20, 5)])
    const r = await report(c.batchId)
    assert.deepEqual(r.rows.map((x: any) => [x.card.percent, x.card.grade, x.card.result]), [['62', 'B2', 'Pass'], ['42.5', 'C2', 'Needs improvement']])
    assert.deepEqual(r.rows[0].card.subjects[0].cells, ['70%', '85%'])
    assert.deepEqual(r.rows[1].card.subjects[0].cells, ['Excused', '60%'])
    await ok(admin('POST', '/reports/publish', { batchId: c.batchId }))
    assert.deepEqual(await code(admin('PUT', `/exams/papers/${a.papers[english]}/marks`, { marks: [] })), [409, 'PUBLISHED'])
    // Another section has its own exams, so its shares are counted apart.
    const other = await setup('E2b', ['Lee'], [english])
    assert.ok((await other.exam('Only', 100)).id)
    assert.deepEqual(await code(admin('POST', `/exams/${a.id}/sections`, { batchIds: [other.batchId], theoryMax: 80, internalMax: 20 })), [400, 'WEIGHTS'])
  })
  test('marks follow a student who changes section', async () => {
    const a = await setup('E3', ['Lou'], [english])
    const e = await a.exam('Unit', 0)
    const b = await classroom(w, w.a, 'E4', ['Moe'])
    await ok(admin('POST', `/exams/${e.id}/sections`, { batchIds: [b.batchId], theoryMax: 80, internalMax: 20 }))
    for (const p of (await ok(admin('GET', `/exams/${e.id}`))).papers) if (p.subject_id !== english) await ok(admin('DELETE', `/exams/papers/${p.id}`))
    await ok(admin('PUT', `/exams/papers/${e.papers[english]}/marks`, { marks: [mark(a.ids[0]!, 72, 18)] }))
    await ok(admin('POST', '/reports/publish', { batchId: a.batchId, examId: e.id }))
    await ok(admin('POST', `/students/${a.ids[0]}/section`, { batchId: b.batchId, from: today }))
    const paper = (await ok(admin('GET', `/exams/${e.id}`))).papers.find((p: any) => p.batch_id === b.batchId)
    await ok(admin('PUT', `/exams/papers/${paper.id}/marks`, { marks: [mark(b.ids[0]!, 40, 10)] }))
    const r = await report(b.batchId, e.id)
    assert.deepEqual([r.published, r.rows.map((x: any) => [x.name, x.missing.length, x.card.percent])], [false, [['Lou', 0, '90'], ['Moe', 0, '50']]])
    assert.deepEqual(await ok(admin('POST', '/reports/publish', { batchId: b.batchId, examId: e.id })), { published: 1 })
  })
  test('paper limits, wrong grades, and other schools', async () => {
    const c = await setup('E5', ['Ned'], [english])
    const e = await c.exam('Quiz', 0)
    await ok(admin('PUT', `/exams/papers/${e.papers[english]}/marks`, { marks: [mark(c.ids[0]!, 45, 0)] }))
    assert.deepEqual(await code(admin('PUT', `/exams/papers/${e.papers[english]}`, { theoryMax: 40, internalMax: 0 })), [409, 'MARKS_ABOVE'])
    await ok(admin('PUT', `/exams/papers/${e.papers[english]}`, { theoryMax: 50, internalMax: 0 }))
    assert.equal((await report(c.batchId, e.id)).rows[0].card.percent, '90')
    assert.deepEqual(await code(admin('DELETE', `/exams/${e.id}`)), [409, 'IN_USE'])
    for (const value of [[{ name: 'A', from: 50 }], [{ name: 'A', from: 50 }, { name: 'B', from: 60 }, { name: 'C', from: 0 }], [{ name: 'A', from: 50 }, { name: 'A', from: 0 }]]) assert.equal((await admin('PUT', '/settings/grades', { value })).status, 400)
    for (const path of [`/exams/${e.id}`, `/exams/papers/${e.papers[english]}`, `/reports?batch=${c.batchId}&exam=${e.id}`, `/reports/students/${c.ids[0]}`, `/syllabus/${english}`]) assert.equal((await w.b.admin('GET', path)).status, 404, path)
  })
})

test('an ICSE Class 10, from the ready-made board to the report card', async () => {
  await ok(w.b.admin('PUT', '/structure/courses', { add: ['icse-secondary'] }))
  const head = w.b.admin
  const course = (await ok(head('GET', '/structure'))).courses.find((c: any) => c.template_key === 'icse-secondary')
  const ten = course.classes[1]
  const of = (name: string) => ten.subjects.find((x: any) => x.name === name)
  assert.deepEqual([of('Physics').part_of, of('Computer Applications').theory_max], ['Science', 50])
  const keys = (await ok(head('GET', '/settings'))).map((x: any) => x.key).filter((k: string) => /^(pass|grades|need)/.test(k))
  assert.deepEqual(keys, ['passPercent', 'grades', 'needIcse', 'passIcse', 'gradesIcse'], 'only the rules of boards the school runs')

  const c = await classroom(w, { ...w.b, classes: [ten] } as any, 'IC', ['Pia'])
  const taken = ten.subjects.filter((x: any) => ['Hindi', 'Physics', 'Chemistry', 'Biology', 'Computer Applications'].includes(x.name)).map((x: any) => x.id)
  await ok(head('PUT', `/students/electives/${c.batchId}`, { choices: [{ studentId: c.ids[0], subjectIds: taken }] }))
  const e = await ok(head('POST', '/exams', { name: 'Final', weight: 0, batchIds: [c.batchId], theoryMax: 80, internalMax: 20 }))
  const papers = (await ok(head('GET', `/exams/${e.id}`))).papers
  assert.deepEqual(papers.filter((x: any) => ['Computer Applications', 'Physics'].includes(x.subject)).map((x: any) => [x.subject, x.theory_max, x.internal_max]).sort(), [['Computer Applications', 50, 50], ['Physics', 80, 20]])
  for (const x of papers) await ok(head('PUT', `/exams/papers/${x.id}/marks`, { marks: !of(x.subject).is_elective || taken.includes(of(x.subject).id) ? [{ studentId: c.ids[0], status: 'present', theory: x.subject === 'Physics' ? 5 : 40, internal: 10 }] : [] }))
  const [{ card }] = (await ok(head('GET', `/reports?batch=${c.batchId}&exam=${e.id}`))).rows
  assert.deepEqual(card.subjects.filter((x: any) => /together/.test(x.name)).map((x: any) => [x.name, x.percent, x.grade]), [['English, together', '50', 'C2'], ['History, Civics and Geography, together', '50', 'C2'], ['Science, together', '38.3', 'D']])
  assert.equal(card.result, 'Pass')

  // An older rule of a subject is not lost when only its name changes, and wrong ones are refused.
  const row = (x: any, more = {}) => ({ id: x.id, name: x.name, elective: x.is_elective, pass: x.pass_percent, passOn: x.pass_on, gradeOnly: x.grade_only, partOf: x.part_of, theoryMax: x.theory_max, internalMax: x.internal_max, ...more })
  const save = (more: object) => head('PUT', `/structure/classes/${ten.id}`, { name: ten.name, otherNames: ten.other_names, subjects: ten.subjects.map((x: any) => row(x, x.name === 'Hindi' ? more : {})), removed: [] })
  assert.equal((await save({ theoryMax: 50 })).status, 400)
  assert.equal((await save({ theoryMax: 0, internalMax: 0 })).status, 400)
  await ok(save({ gradeOnly: true }))
  const after = (await ok(head('GET', `/reports?batch=${c.batchId}&exam=${e.id}`))).rows[0].card.subjects.find((x: any) => x.name === 'Hindi')
  assert.deepEqual([after.cells, after.percent, after.grade], [['', '', ''], '', 'C2'])

  // The school's own pass mark for the board, and back to the usual one.
  const board = async () => (await ok(head('GET', '/structure'))).courses.find((x: any) => x.id === course.id)
  const pass = (value: unknown) => head('PUT', '/structure/courses', { pass: { [course.id]: value } })
  const outcome = async () => (await ok(head('GET', `/reports?batch=${c.batchId}&exam=${e.id}`))).rows[0].card.result
  assert.deepEqual([(await board()).usual_pass, (await board()).pass_percent], [33, null])
  await ok(pass(51))
  assert.deepEqual([(await board()).pass_percent, await outcome()], [51, 'Needs improvement'], 'English has 50')
  assert.deepEqual([(await pass(101)).status, (await pass(33.5)).status, (await pass(-1)).status], [400, 400, 400])
  assert.equal((await w.a.admin('PUT', '/structure/courses', { pass: { [course.id]: 1 } })).status, 404, 'not the board of another school')
  await ok(pass(33))
  assert.deepEqual([(await board()).pass_percent, await outcome()], [null, 'Pass'])
  // While adding: a ready-made one, and one of their own.
  await ok(head('PUT', '/structure/courses', { add: ['state-secondary'], pass: { 'state-secondary': 40 } }))
  await ok(head('POST', '/structure/courses', { name: 'Cambridge', otherNames: '', pass: 45 }))
  const { courses } = await ok(head('GET', '/structure'))
  assert.deepEqual(['State Board High School', 'Cambridge'].map((n) => { const x = courses.find((y: any) => y.name === n); return [x.usual_pass, x.pass_percent] }), [[35, 40], [33, 45]])
})
