#!/usr/bin/env node
// The security agent. It reads the code and the dependencies, not a running server, so it runs anywhere in seconds
// and on every push. It fails the build on a real hole; it also prints a short list of things a person should glance at.
// The running-server side of security — who can reach what, cross-school isolation, injection, stolen cookies — is in
// api/src/test/security.test.ts. Run this one with: npm run security
import { execSync } from 'node:child_process'
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { dirname, join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const rel = (p) => relative(root, p)
const read = (p) => readFileSync(p, 'utf8')
const SKIP = new Set(['node_modules', 'dist', '.git', 'build', 'coverage'])

/** Every file under a folder, by extension, skipping builds and dependencies. */
function walk(dir, exts, out = []) {
  for (const name of readdirSync(dir)) {
    if (SKIP.has(name)) continue
    const p = join(dir, name)
    const s = statSync(p)
    if (s.isDirectory()) walk(p, exts, out)
    else if (exts.some((e) => name.endsWith(e))) out.push(p)
  }
  return out
}
const lineOf = (text, index) => text.slice(0, index).split('\n').length
const fail = [] // a real hole: the scan exits non-zero
const look = [] // worth a human glance: printed, does not fail

const codeDirs = ['api/src', 'web/src'].map((d) => join(root, d))
const codeFiles = codeDirs.flatMap((d) => walk(d, ['.ts', '.tsx'])).filter((p) => !p.endsWith('.test.ts') && !p.endsWith('.test.tsx'))

// ───────── 1. Every HTTP route carries exactly one access rule ─────────
// A route with none is refused at run time by the guard, but a person should never be able to ship one by mistake.
const ACCESS = /@(Needs|AdminOnly|LoggedIn|PlatformOwner|ParentOnly|ParentOrStudent|Public)\b/
const HTTP = /@(Get|Post|Put|Delete|Patch)\(/
for (const p of codeFiles.filter((p) => read(p).includes('@Controller('))) {
  const lines = read(p).split('\n')
  let group = [] // the decorator lines stacked above a method
  for (let i = 0; i < lines.length; i++) {
    const t = lines[i].trim()
    if (t.startsWith('@')) { group.push({ t, i }); continue }
    if (group.length) {
      const text = group.map((g) => g.t).join(' ')
      if (HTTP.test(text) && !ACCESS.test(text))
        fail.push(`${rel(p)}:${group[0].i + 1}  a route with no access rule (@Needs / @AdminOnly / @LoggedIn / @Public …)`)
    }
    group = []
  }
}

// ───────── 2. No way to run arbitrary code or a shell from the app itself ─────────
// `child_process`, eval and friends are how a dependency or a bad input turns into code execution. The server code uses none.
const DANGER = [
  { re: /(?<![.\w])eval\s*\(/, what: 'eval() runs arbitrary code' },
  { re: /new\s+Function\s*\(/, what: 'new Function() runs arbitrary code' },
  { re: /\bchild_process\b/, what: 'child_process can run shell commands' },
  { re: /(?<![.\w])(execSync|execFileSync|spawnSync)\s*\(/, what: 'a synchronous shell/process call' },
]
for (const p of codeFiles) {
  const text = read(p)
  for (const { re, what } of DANGER) {
    const m = text.match(re)
    if (m) fail.push(`${rel(p)}:${lineOf(text, m.index)}  ${what}`)
  }
}

// ───────── 3. No secret is committed in the code ─────────
const SECRET = [
  { re: /-----BEGIN (?:RSA |EC |OPENSSH |DSA |PGP )?PRIVATE KEY-----/, what: 'a private key' },
  { re: /\bAKIA[0-9A-Z]{16}\b/, what: 'an AWS access key' },
  { re: /\bxox[baprs]-[0-9A-Za-z-]{10,}/, what: 'a Slack token' },
  { re: /\bAIza[0-9A-Za-z_\-]{35}\b/, what: 'a Google API key' },
  { re: /\b(?:ghp|gho|ghu|ghs|ghr)_[0-9A-Za-z]{36}\b/, what: 'a GitHub token' },
]
for (const p of walk(root, ['.ts', '.tsx', '.js', '.mjs', '.json', '.yaml', '.yml', '.env']).filter((p) => !p.endsWith('.example') && !p.endsWith('.test.ts') && !p.endsWith('package-lock.json'))) {
  const text = read(p)
  for (const { re, what } of SECRET) {
    const m = text.match(re)
    if (m) fail.push(`${rel(p)}:${lineOf(text, m.index)}  looks like ${what} committed in the code`)
  }
}

// ───────── 4. Known holes in the dependencies we ship ─────────
// npm keeps a public list of security advisories. A high or critical one in a dependency that ships to the server is a real risk.
try {
  let out = ''
  try { out = execSync('npm audit --omit=dev --json', { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }) }
  catch (e) { out = e.stdout || '' } // npm exits non-zero when it finds something; the report is still on stdout
  const v = JSON.parse(out).metadata?.vulnerabilities
  if (!v) throw new Error('no answer from npm')
  if (v.critical || v.high) fail.push(`dependencies: ${v.critical || 0} critical and ${v.high || 0} high known vulnerabilities — run \`npm audit --omit=dev\` and update`)
  if (v.moderate || v.low) look.push(`dependencies: ${v.moderate || 0} moderate and ${v.low || 0} low advisories (npm audit --omit=dev)`)
  if (!v.critical && !v.high && !v.moderate && !v.low) look.push('dependencies: npm audit found nothing in what ships to the server')
} catch {
  // A check that did not run must not look like one that passed.
  if (process.env.CI) fail.push('dependencies: npm audit could not run')
  look.push('dependencies: could not run npm audit here (no network?) — run `npm audit --omit=dev` where there is one')
}

// ───────── Things to glance at (do not fail the build) ─────────
// Data always reaches SQL through $1, $2 placeholders. Some queries also drop a fixed code word into the text — a table name,
// or today's date — which is safe while that word is a code constant and never anything a user typed. The injection test in
// security.test.ts proves the discipline at run time; here we only count them, so a sudden jump is noticed.
let sql = 0
for (const p of codeFiles) for (const _ of read(p).matchAll(/(?:q\.rows|q\.one|\.query)\(\s*`[^`]*\$\{/g)) sql++
look.push(`${sql} queries place a fixed code word (a table name, today's date) into SQL text; data still goes through $1, $2 — security.test.ts checks this at run time`)
// Raw HTML is the usual way an app gets an XSS hole, so list every place it is rendered for a person to confirm the source.
for (const p of codeFiles) {
  const text = read(p)
  for (const m of text.matchAll(/dangerouslySetInnerHTML|\.innerHTML\s*=/g)) look.push(`${rel(p)}:${lineOf(text, m.index)}  raw HTML is rendered — confirm it is not built from anything a user typed`)
}

// ───────── Report ─────────
const show = (title, items) => { console.log(`\n${title} (${items.length})`); for (const s of items.sort()) console.log('  - ' + s) }
console.log('Security scan of the school app')
show('MUST FIX', fail)
show('GLANCE AT', look)
console.log(`\n${fail.length ? `FAILED — ${fail.length} thing(s) to fix before deploying.` : 'PASSED — no open holes found. The list above is for a quick human glance.'}`)
process.exitCode = fail.length ? 1 : 0
