/**
 * Photographs every screen of the guides, on a computer and on a phone, and measures where each number goes.
 * It needs the app running with fresh demo data (`npm run demo`, see README.md), and Chrome. It changes the demo data.
 *   npm run pictures -w site              all topics
 *   npm run pictures -w site -- fees      only these
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { chromium } from 'playwright-core'
import sharp from 'sharp'
import { TOPICS } from './topics.mjs'

const APP = process.env.APP ?? 'http://localhost:3000'
const PASSWORD = 'Demo@1234'
const OUT = new URL('./pictures/', import.meta.url)
const LIST = new URL('./pictures.json', import.meta.url)
const only = process.argv.slice(2)
mkdirSync(OUT, { recursive: true })

const browser = await chromium.launch({ ...(process.env.CHROME ? { executablePath: process.env.CHROME } : { channel: 'chrome' }), args: ['--no-sandbox', '--lang=en-IN'], env: { ...process.env, LANGUAGE: 'en_IN' } }) // Dates show as in India.
const people = {}
async function person(name, phone) {
  const key = `${name}/${phone}`
  if (people[key]) return people[key]
  const context = await browser.newContext({ baseURL: APP, locale: 'en-IN', timezoneId: 'Asia/Kolkata', deviceScaleFactor: phone ? 2 : 1.5, viewport: { width: phone ? 390 : 1280, height: phone ? 760 : 800 }, geolocation: { latitude: 17.44, longitude: 78.38 }, permissions: ['geolocation'], reducedMotion: 'reduce' })
  if (name) {
    await context.request.post('/api/auth/login', { data: { identifier: name, password: PASSWORD } })
    await context.request.post('/api/auth/tour-seen')
  }
  return (people[key] = context)
}
const ask = async (name, method, path, data) => {
  const r = await (await person(name, false)).request[method](`/api${path}`, data ? { data } : undefined)
  if (!r.ok()) throw new Error(`${method} ${path}: ${await r.text()}`)
  return r.headers()['content-type']?.includes('json') ? r.json() : null
}
const indiaToday = () => new Date(Date.now() + 5.5 * 3_600_000).toISOString().slice(0, 10)

/** Things that must have happened before some screens make sense. */
async function prepare() {
  const parent = await ask('80000 10001', 'get', '/auth/me')
  await ask('80000 10001', 'post', `/my/${parent.children[0].id}/leave`, { from: indiaToday(), to: indiaToday(), reason: 'Fever' }).catch(() => {})
  // The first child gets a login, for the parent's page about it.
  await ask('admin@demo.test', 'post', `/students/${parent.children[0].id}/login`)
  // A discount and a waiver, so that the list of concessions has something to show.
  const students = await ask('admin@demo.test', 'get', '/students')
  for (const [i, kind, percent, reason] of [[8, 'discount', 10, 'Sibling concession'], [11, 'waiver', 100, 'Approved by management']]) {
    const s = students.rows[i]
    const { charges } = await ask('admin@demo.test', 'get', `/fees/students/${s.id}`)
    await ask('admin@demo.test', 'post', `/fees/students/${s.id}/reductions`, { kind, percent, reason, chargeIds: [charges.findLast((c) => c.due_paise > 0).id] }).catch(() => {})
  }
  // A chapter and a test of the teacher's own.
  const [teacher, admin] = ['teacher@demo.test', 'admin@demo.test']
  const batch = (await ask(teacher, 'get', '/batches'))[0]
  const subject = (await ask(admin, 'get', '/structure')).courses[0].classes[0].subjects[0]
  if ((await ask(teacher, 'get', `/syllabus/${subject.id}`)).chapters.some((c) => c.title === 'Rhymes and sounds')) return
  const chapter = await ask(teacher, 'post', `/syllabus/${subject.id}/chapters`, { title: 'Rhymes and sounds' })
  await ask(teacher, 'post', `/syllabus/chapters/${chapter.id}/questions`, { questions: [['Which word starts with B?', ['Ball', 'Cat', 'Sun'], 0], ['Which word sounds like cat?', ['Dog', 'Hat', 'Cup'], 1], ['Which one is a colour?', ['Red', 'Run', 'Ten'], 0]].map(([body, options, answer]) => ({ body, options, answer, marks: 1 })) })
  const questionIds = (await ask(teacher, 'get', `/syllabus/${subject.id}`)).chapters[0].questions.map((x) => x.id)
  await ask(teacher, 'post', '/tests', { subjectId: subject.id, batchIds: [batch.id], title: 'Sounds quiz', lastDate: new Date(Date.now() + 6 * 86_400_000).toISOString().slice(0, 10), questionIds })
}
/** The next year and its sections, so that students have somewhere to move to. Done last, since other screens would show them. */
async function nextYear() {
  const years = await ask('admin@demo.test', 'get', '/years')
  if (years.some((y) => y.status === 'future')) return
  const year = await ask('admin@demo.test', 'post', '/years', { startYear: Number(years[0].starts_on.slice(0, 4)) + 1 })
  const { courses } = await ask('admin@demo.test', 'get', '/structure')
  for (const c of courses.flatMap((x) => x.classes)) await ask('admin@demo.test', 'post', '/batches', { name: 'A', standardId: c.id, yearId: year.id })
}

const wide = { width: 1280, height: 800 }
const missing = []
async function shoot(id, n, view, phone) {
  const context = await person(view.as, phone)
  const shots = []
  const size = phone ? { width: 390, height: view.as === null ? 460 : 760 } : { width: view.w ?? wide.width, height: view.h ?? wide.height }
  const take = async (page, name, steps) => {
    await page.evaluate(() => document.fonts.ready)
    await page.waitForTimeout(500)
    // No picture shows a phone number that could be someone's, or the address of this computer.
    await page.evaluate(() => {
      const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT)
      for (let n = walk.nextNode(); n; n = walk.nextNode()) n.data = n.data.replace(/\b[6-9]\d{4} ?\d{5}\b/g, '98XXX XXXXX').replace(/https?:\/\/localhost:\d+/, 'https://yourschool.example')
      for (const i of document.querySelectorAll('input')) if (/^[6-9]\d{4} ?\d{5}$/.test(i.value)) i.value = '98XXX XXXXX'
    })
    // On a phone, what the step is about may be further down.
    const spots = []
    for (const [step, find] of steps) {
      const target = phone && find.phone ? page.locator(find.phone).first() : find(page)
      if (!(await target.isVisible().catch(() => false))) continue
      // Something may lie over it, such as a form.
      const covered = await target.evaluate((e) => { const r = e.getBoundingClientRect(), side = document.querySelector('.side, dialog[open]'); if (!side || side.contains(e)) return false; const s = side.getBoundingClientRect(); return side.matches('dialog') || (r.left + r.width / 2 > s.left && r.left + r.width / 2 < s.right) })
      if (!covered) spots.push([step, target])
    }
    if (!spots.length) return []
    const height = size.height
    const y = async (t) => (await t.boundingBox()).y + (await page.evaluate(() => scrollY))
    const tops = []
    for (const [, t] of spots) tops.push(await y(t))
    const [low, high] = [Math.min(...tops), Math.max(...tops)]
    // A page that is longer than the window is taken in one long picture, but only as far as it is needed.
    const need = phone ? Math.min(1500, Math.max(height, high + 170)) : height
    if (need > height) await page.setViewportSize({ width: size.width, height: Math.round(need) })
    await page.waitForTimeout(250)
    if (high > need) await page.evaluate((to) => scrollTo(0, to), Math.max(0, low - 160))
    await page.waitForTimeout(150)
    const seen = page.viewportSize()
    const at = {}
    for (const [step, t] of spots) {
      // A row of buttons is as wide as its buttons, not as the page.
      const r = await t.evaluate((e) => {
        const all = getComputedStyle(e).display === 'flex' && e.children.length > 1 && e.matches('.tabs, .actions, .counts, .month, .policy, .letters') ? [...e.children] : [e]
        const rects = all.map((x) => x.getBoundingClientRect()).filter((x) => x.width)
        const [x, y] = [Math.min(...rects.map((q) => q.left)), Math.min(...rects.map((q) => q.top))]
        return { x, y, width: Math.max(...rects.map((q) => q.right)) - x, height: Math.max(...rects.map((q) => q.bottom)) - y }
      })
      const [left, top, right, bottom] = [Math.max(3, r.x - 5), Math.max(3, r.y - 5), Math.min(seen.width - 3, r.x + r.width + 5), Math.min(seen.height - 3, r.y + r.height + 5)]
      if (bottom - top < 8 || right - left < 8) continue
      at[step] = [left / seen.width, top / seen.height, (right - left) / seen.width, (bottom - top) / seen.height].map((x) => Math.round(x * 10000) / 100)
    }
    if (!Object.keys(at).length) return []
    const file = `${id}-${n}${name}${phone ? '-phone' : ''}.webp`
    writeFileSync(new URL(file, OUT), await sharp(await page.screenshot()).webp({ quality: 78, effort: 6 }).toBuffer())
    shots.push({ file, width: seen.width, height: seen.height, at })
    return Object.keys(at)
  }
  const page = await context.newPage()
  page.setDefaultTimeout(9000)
  await page.setViewportSize(size)
  try {
    const steps = Object.entries(view.at)
    let left = steps
    if (phone && view.list) {
      await page.goto(view.list)
      await page.locator('.people a').first().waitFor()
      const done = await take(page, 'a', steps)
      left = steps.filter(([s]) => !done.includes(s))
      await page.setViewportSize(size)
    }
    if (view.trip) {
      await page.goto('/bus')
      const start = page.getByRole('button', { name: 'Start morning trip' })
      const running = page.getByRole('button', { name: /^(Open|Go on with|Continue).*trip/ })
      await start.or(running).first().waitFor()
      await start.or(running).first().click()
      await page.waitForURL(/trip=/)
    }
    if (view.go || view.as === null) await page.goto(view.go ?? '/')
    await page.waitForLoadState('networkidle').catch(() => {})
    for (const step of view.do ?? []) await step(page)
    const done = left.length ? await take(page, '', left) : []
    if (!phone) for (const [s] of steps) if (!done.includes(s)) missing.push(`${id} view ${n} step ${s}`)
  } catch (e) {
    missing.push(`${id} view ${n}${phone ? ' phone' : ''}: ${e.message.split('\n')[0]}`)
    await page.screenshot({ path: `/tmp/failed-${id}-${n}${phone ? '-phone' : ''}.png` })
  }
  await page.close()
  return shots
}

let list = {}
try { list = JSON.parse(readFileSync(LIST, 'utf8')) } catch { /* the first time there is none */ }
await prepare()
const ids = Object.keys(TOPICS).filter((id) => !only.length || only.includes(id)).sort((a, b) => !!TOPICS[a].last - !!TOPICS[b].last)
for (const id of ids) {
  if (TOPICS[id].last) await nextYear()
  list[id] = []
  for (const [i, view] of TOPICS[id].views.entries()) list[id].push({ computer: await shoot(id, i + 1, view, false), phone: await shoot(id, i + 1, view, true) })
  process.stdout.write('.')
}
writeFileSync(LIST, JSON.stringify(Object.fromEntries(Object.keys(TOPICS).filter((k) => list[k]).map((k) => [k, list[k]])), null, 1) + '\n')
await browser.close()
console.log(`\n${ids.length} topics.`, missing.length ? `Not found:\n  ${missing.join('\n  ')}` : 'Every step points at something.')
