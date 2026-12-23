// Checks the texts, the pictures and every link of the finished website. Run `npm run build -w site` first.
import assert from 'node:assert/strict'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { test } from 'node:test'
import { LANGUAGES } from './config.mjs'
import { GUIDES, TOPICS } from './topics.mjs'

const read = async (l) => (await import(`./text/${l}.mjs`)).default
const en = await read('en')
const pictures = JSON.parse(readFileSync(new URL('./pictures.json', import.meta.url), 'utf8'))
const names = (s) => [...s.matchAll(/\*\*(.+?)\*\*/g)].map((m) => m[1]).sort()
/** The shape of a text: the same keys, the same lists, and the same names of buttons. */
const shape = (v) => (typeof v === 'string' ? names(v) : Array.isArray(v) ? v.map(shape) : Object.fromEntries(Object.entries(v).sort(([a], [b]) => (a < b ? -1 : 1)).map(([k, x]) => [k, shape(x)])))

test('every topic has a text, a guide and its pictures', () => {
  const used = new Set(Object.values(GUIDES).flatMap((g) => g.topics))
  assert.deepEqual([...used].sort(), Object.keys(TOPICS).sort())
  assert.deepEqual(Object.keys(en.topics).sort(), Object.keys(TOPICS).sort())
  for (const [id, t] of Object.entries(en.topics)) {
    const shown = new Set(pictures[id].flatMap((v) => v.computer).flatMap((s) => Object.keys(s.at)))
    assert.deepEqual([...shown].sort(), t.s.map((_, i) => String(i + 1)), `${id}: each step is pointed at in a picture`)
    for (const s of pictures[id].flatMap((v) => [...v.computer, ...v.phone])) {
      assert.ok(existsSync(new URL(`./pictures/${s.file}`, import.meta.url)), s.file)
      for (const [n, [l, top, w, h]] of Object.entries(s.at)) assert.ok(l > -1 && top > -1 && w > 0 && h > 0 && l + w < 101 && top + h < 101, `${s.file}: number ${n} is inside the picture`)
    }
  }
})

const app = new URL('../web/src/', import.meta.url)
test('every button that the guides name is in the app', { skip: !existsSync(app) }, () => {
  const code = [...readdirSync(app, { recursive: true }).filter((f) => /\.tsx?$/.test(f)).map((f) => new URL(f, app)), new URL('../api/src/settings/registry.ts', import.meta.url), new URL('../api/src/common/permissions.ts', import.meta.url)].map((f) => readFileSync(f, 'utf8')).join('\n').replaceAll('&apos;', '’')
  assert.deepEqual([...new Set(names(JSON.stringify([en.first, en.topics])))].filter((n) => !code.includes(n) && !/^(Start (morning|evening) trip|Take today’s attendance)$/.test(n)), [])
})

for (const l of Object.keys(LANGUAGES)) test(`${LANGUAGES[l]} says everything English says, with the same button names`, async () => assert.deepEqual(shape(await read(l)), shape(en)))

test('every link and picture of the website exists', () => {
  const dist = new URL('./dist/', import.meta.url)
  const pages = readdirSync(dist, { recursive: true }).filter((f) => f.endsWith('.html'))
  assert.equal(pages.length, 13 * Object.keys(LANGUAGES).length)
  for (const f of pages) {
    const at = new URL(f, dist)
    const html = readFileSync(at, 'utf8')
    assert.ok(!html.includes('undefined') && !/\*\*|__/.test(html), `${f} has a hole in it`)
    for (const [, link] of html.matchAll(/(?:href|src)="([^"]+)"/g)) {
      if (/^(\/|https?:|tel:|mailto:)/.test(link)) continue
      const to = new URL(link, at)
      assert.ok(existsSync(new URL(to.pathname, 'file:')), `${f} links to ${link}`)
      if (to.hash) assert.ok(html.includes(`id="${to.hash.slice(1)}"`), `${f} has no ${to.hash}`)
    }
  }
})
