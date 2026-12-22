// Makes the website in dist/: plain HTML files that any web server can give out.
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import * as icons from 'lucide-react'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { APP_URL, LANGUAGES, NAME } from './config.mjs'
import { GUIDES, TOPICS, WHERE } from './topics.mjs'

const here = (p) => new URL(p, import.meta.url)
const DIST = here('./dist/')
const pictures = JSON.parse(readFileSync(here('./pictures.json'), 'utf8'))
const texts = {}
for (const lang of Object.keys(LANGUAGES)) if (existsSync(here(`./text/${lang}.mjs`))) texts[lang] = (await import(`./text/${lang}.mjs`)).default

const safe = (s) => String(s).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;')
/** Two stars around a name mark it as a button or a box of the app. */
const rich = (s) => safe(s).replace(/\*\*(.+?)\*\*/g, '<b class="ui">$1</b>').replace(/__(.+?)__/g, '<b>$1</b>')
const icon = (name) => { if (!icons[name]) throw new Error(`Lucide has no icon ${name}`); return renderToStaticMarkup(createElement(icons[name], { 'aria-hidden': true })) }
const tile = (name, tone) => `<span class="tile t${tone}">${icon(name)}</span>`

function page(lang, file, { title, active, body, wide, phone }) {
  const x = texts[lang]
  const up = '../'.repeat((lang === 'en' ? 0 : 1) + file.split('/').length - 1)
  const own = up.slice(lang === 'en' ? 0 : 3)
  const to = (l) => `${up}${l === 'en' ? '' : `${l}/`}${file}`
  const nav = [['index.html', x.ui.home], ['about.html', x.ui.about], ['guide.html', x.ui.guide]]
  const html = `<!doctype html>
<html lang="${lang}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${safe(title)} | ${safe(NAME)}</title>
<meta name="description" content="${safe(x.home.p)}">
${Object.keys(texts).map((l) => `<link rel="alternate" hreflang="${l}" href="${to(l)}">`).join('\n')}
<link rel="icon" href="${up}assets/icon.svg">
<link rel="stylesheet" href="${up}assets/style.css">
<script src="${up}assets/site.js" defer></script>
</head>
<body${wide ? ' class="wide"' : ''}${phone ? ' data-auto="phone"' : ''}>
<a class="skip" href="#main">${x.ui.skip}</a>
<header class="top"><div class="in">
<a class="brand" href="${own}index.html"><img src="${up}assets/icon.svg" alt="" width="38" height="38"><span><b>${safe(NAME)}</b><small>${x.ui.tagline}</small></span></a>
<button class="menu" aria-expanded="false" aria-controls="nav">${icon('Menu')}<span>${x.ui.menu}</span></button>
<nav id="nav">${nav.map(([f, t]) => `<a href="${own}${f}"${f === active ? ' aria-current="page"' : ''}>${t}</a>`).join('')}
<a class="button main" href="${safe(APP_URL)}">${x.ui.app}${icon('ArrowUpRight')}</a>
<span class="langs" role="group" aria-label="${x.ui.language}">${icon('Languages')}${Object.keys(texts).map((l) => `<a href="${to(l)}" lang="${l}" data-lang="${l}"${l === lang ? ' aria-current="true"' : ''}>${LANGUAGES[l]}</a>`).join('')}</span></nav>
</div></header>
<main id="main">
${body({ x, up, own, pic: (f) => `${up}assets/pictures/${f}` })}
</main>
<footer><div class="in">
<div><b>${safe(NAME)}</b><p>${x.ui.tagline}. ${x.ui.footer}</p></div>
<div><b>${x.ui.pages}</b>${nav.map(([f, t]) => `<a href="${own}${f}">${t}</a>`).join('')}<a href="${safe(APP_URL)}">${x.ui.app}</a></div>
<div><b>${x.ui.guides}</b>${Object.keys(GUIDES).map((g) => `<a href="${own}guides/${g}.html">${x.roles[g].name}</a>`).join('')}</div>
</div></footer>
</body>
</html>
`
  const out = new URL(`${lang === 'en' ? '' : `${lang}/`}${file}`, DIST)
  mkdirSync(new URL('.', out), { recursive: true })
  writeFileSync(out, html)
}

const shot = (list, pic, alt) => { const s = list[0]; return `<img src="${pic(s.file)}" width="${s.width}" height="${s.height}" alt="${safe(alt)}" loading="lazy">` }
const cards = (list, names) => `<ul class="cards">${list.map(([h, p], i) => `<li>${tile(names[i], i % 6)}<h3>${h}</h3><p>${rich(p)}</p></li>`).join('')}</ul>`
const roles = (x, own) => `<ul class="cards roles">${Object.entries(GUIDES).map(([g, { icon: i, topics }], n) => `<li><a href="${own}guides/${g}.html">${tile(i, n)}<h3>${x.roles[g].name}</h3><p>${x.roles[g].does}</p><small><span>${topics.length} ${x.ui.topics}</span><b>${x.ui.open} ${icon('ArrowRight')}</b></small></a></li>`).join('')}</ul>`

const home = ({ x, own, pic }) => {
  const h = x.home
  const buttons = `<p class="buttons"><a class="button main" href="${safe(APP_URL)}">${x.ui.app}</a><a class="button" href="${own}guide.html">${icon('BookOpen')}${x.ui.guides}</a><a class="button" href="${own}about.html">${x.ui.about}</a></p>`
  return `<section class="hero"><div><span class="pill">${h.pill}</span><h1>${h.h1}</h1><p>${h.p}</p>${buttons}</div>
<figure class="pair"><div class="screen">${shot(pictures.home[0].computer, pic, x.ui.alt).replace(' loading="lazy"', '')}</div><div class="screen phone">${shot(pictures.child[0].phone, pic, x.ui.alt).replace(' loading="lazy"', '')}</div><figcaption>${h.caption}</figcaption></figure></section>
<ul class="facts">${h.facts.map(([n, t]) => `<li><b>${n}</b><span>${t}</span></li>`).join('')}</ul>
<section class="box"><span class="pill">${h.start.pill}</span><h2>${h.start.h}</h2><p class="lead">${h.start.p}</p>
<div class="screen">${shot(pictures['admit-many'][0].computer, pic, x.ui.alt)}</div>${cards(h.start.cards, ['Table', 'QrCode', 'UsersRound'])}</section>
<section class="box"><span class="pill">${h.bus.pill}</span><h2>${h.bus.h}</h2><p class="lead">${h.bus.p}</p>
<p class="needs"><span>${h.bus.needs}</span>${h.bus.chips.map((c) => `<b>${c}</b>`).join('')}</p>
<div class="ride" role="img" aria-label="${safe(`${h.bus.demo.route}. ${h.bus.demo.eta}`)}"><header><b>${icon('Bus')}${h.bus.demo.route}</b><span class="live">${h.bus.demo.live}</span><span>${h.bus.demo.eta}</span></header><ol>${h.bus.demo.stops.map((s, i) => `<li class="${i < 1 ? 'done' : i === 1 ? 'mine' : ''}"><i></i><b>${s}</b>${i === 1 ? `<small>${h.bus.demo.mine}</small>` : ''}</li>`).join('')}</ol></div>
${cards(h.bus.cards, ['Smartphone', 'MapPin', 'TriangleAlert'])}</section>
<section id="does"><span class="pill">${h.does.pill}</span><h2>${h.does.h}</h2><p class="lead">${h.does.p}</p>${cards(h.does.cards, ['CalendarCheck', 'ReceiptIndianRupee', 'MessageSquare', 'CalendarRange', 'FilePenLine', 'Award', 'Network', 'ArrowUpRight'])}</section>
<section><h2>${h.who.h}</h2><p class="lead">${h.who.p}</p>${roles(x, own)}</section>
<section><h2>${h.compare.h}</h2><div class="scroll"><table><thead><tr>${h.compare.cols.map((c) => `<th scope="col">${c}</th>`).join('')}</tr></thead><tbody>${h.compare.rows.map((r) => `<tr><th scope="row">${r[0]}</th><td>${r[1]}</td><td>${icon('Check')}${r[2]}</td></tr>`).join('')}</tbody></table></div></section>
<section class="box end"><h2>${h.end.h}</h2><p class="lead">${h.end.p}</p>${buttons}</section>`
}

const about = ({ x, own, pic }) => {
  const a = x.about
  return `<section class="intro"><span class="pill">${a.pill}</span><h1>${a.h1}</h1><p class="lead">${a.p}</p><div class="screen">${shot(pictures.accounts[0].computer, pic, x.ui.alt)}</div></section>
<section class="text"><h2>${a.whyH}</h2>${a.why.map((p) => `<p>${p}</p>`).join('')}</section>
<section><h2>${a.rolesH}</h2><p class="lead">${a.rolesP}</p>${roles(x, own)}</section>
<section><h2>${a.yearH}</h2><ol class="year">${a.year.map(([h, p]) => `<li><h3>${h}</h3><p>${p}</p></li>`).join('')}</ol></section>
<section id="safe"><h2>${a.safeH}</h2>${cards(a.safe, ['School', 'Eye', 'Lock', 'ReceiptText', 'History', 'KeyRound'])}</section>
<section class="box text"><h2>${a.notH}</h2><ul class="dots">${a.not.map((p) => `<li>${p}</li>`).join('')}</ul></section>`
}

const guide = ({ x, own }) => {
  const g = x.guide
  return `<section class="intro middle"><span class="pill">${g.pill}</span><h1>${g.h1}</h1><p class="lead">${g.p}</p></section>
<section>${roles(x, own)}</section>
<section class="note">${tile('Lightbulb', 4)}<div><h2>${g.beforeH}</h2><ol>${g.before.map((p, i) => `<li>${i + 1}. ${rich(p)}</li>`).join('')}</ol></div></section>
<section class="box" id="words"><h2>${icon('BookOpen')} ${g.wordsH}</h2><p class="lead">${g.wordsP}</p><dl class="words">${g.words.map(([w, p], i) => `<div><dt>${i + 1}. ${w}</dt><dd>${p}</dd></div>`).join('')}</dl></section>
<section id="asks" class="middle"><h2>${g.askH}</h2><dl class="words">${g.ask.map(([q, a]) => `<div><dt>${q}</dt><dd>${rich(a)}</dd></div>`).join('')}</dl></section>`
}

/** One picture with its numbers. The numbers are not part of the picture, so every language uses the same one. */
const figure = (s, kind, pic, alt) => `<div class="screen ${kind}" style="--w:${s.width}px"><img src="${pic(s.file)}" width="${s.width}" height="${s.height}" alt="${safe(alt)}" loading="lazy">${Object.entries(s.at).map(([n, [l, t, w, h]]) => `<span data-at="${n}" class="spot c${n}${l < 4 ? ' in' : ''}${t < 3 ? ' low' : ''}" style="left:${l}%;top:${t}%;width:${w}%;height:${h}%"><b>${n}</b></span>`).join('')}</div>`
const role = (name) => ({ x, own, pic }) => {
  const { topics, first } = GUIDES[name]
  const r = x.roles[name]
  return `<header class="banner"><p><a class="button" href="${own}guide.html">${icon('ArrowLeft')}${x.ui.all}</a>
<span class="views" role="group" aria-label="${x.ui.view}">${[['auto', 'MonitorSmartphone'], ['phone', 'Smartphone'], ['computer', 'Monitor']].map(([v, i]) => `<button data-view="${v}" aria-pressed="${v === 'auto'}">${icon(i)}${x.ui[v]}</button>`).join('')}</span><button class="print">${icon('Printer')}${x.ui.print}</button></p>
<span class="pill">${icon(GUIDES[name].icon)}${r.name} ${x.ui.handbook}</span><h1>${r.name}: ${x.ui.full}</h1><p class="lead">${r.does}</p></header>
<div class="guide"><aside><details open><summary>${icon('List')}${x.ui.onThis}</summary><nav aria-label="${x.ui.onThis}"><ol><li class="zero"><a href="#start">${x.ui.start}</a></li>${topics.map((t) => `<li><a href="#${t}">${x.topics[t].t}</a></li>`).join('')}</ol></nav></details></aside>
<div class="topics"><article id="start"><h2><span class="number">${icon('Flag')}</span>${x.first[name].h}</h2><p>${x.first[name].p}</p>
<ol class="first">${x.first[name].s.map(([h, t], n) => `<li><b>${n + 1}</b><span><a href="#${first[n]}">${h}</a> ${rich(t)}</span></li>`).join('')}</ol></article>
${topics.map((id, i) => {
    const t = x.topics[id]
    const { page: at, where = WHERE[at] } = TOPICS[id]
    return `<article id="${id}"${at ? ` data-page="${at}"` : ''}><h2><span class="number">${i + 1}</span>${t.t}</h2>
<p class="why"><b>${x.ui.why}:</b> ${rich(t.w)}</p>${where ? `<p class="where">${icon('MapPin')}${[x.ui.menu, ...where].map((w) => `<span>${safe(w)}</span>`).join(icon('ChevronRight'))}</p>` : ''}
<ol class="steps">${t.s.map((s, n) => `<li><div class="c${n + 1}" data-step="${n + 1}"><b>${n + 1}</b><span>${rich(s)}</span></div></li>`).join('')}</ol>
${pictures[id].map((v) => ['computer', 'phone'].map((k) => (v[k].length ? `<figure class="${k}-only">${v[k].map((s) => figure(s, k, pic, `${x.ui.alt}: ${t.t}`)).join('')}</figure>` : '')).join('')).join('')}
<p class="caption">${rich(t.c)}</p>
${t.note ? `<p class="tip important">${icon('TriangleAlert')}<span><b>${x.ui.note}:</b> ${rich(t.note)}</span></p>` : ''}${t.tip ? `<p class="tip">${icon('Lightbulb')}<span><b>${x.ui.tip}:</b> ${rich(t.tip)}</span></p>` : ''}</article>`
  }).join('\n')}
<p><a href="#main">${x.ui.top}</a></p></div></div>`
}

rmSync(DIST, { recursive: true, force: true })
mkdirSync(new URL('assets/fonts/', DIST), { recursive: true })
for (const f of ['style.css', 'site.js']) cpSync(here(`./${f}`), new URL(`assets/${f}`, DIST))
cpSync(here('../web/public/icon.svg'), new URL('assets/icon.svg', DIST))
cpSync(here('./pictures/'), new URL('assets/pictures/', DIST), { recursive: true })
const font = (name) => cpSync(new URL(import.meta.resolve(name)), new URL(`assets/fonts/${name.split('/').at(-1)}`, DIST))
for (const part of ['latin', 'latin-ext']) font(`@fontsource-variable/lexend/files/lexend-${part}-wght-normal.woff2`)
for (const w of [400, 700]) { font(`@fontsource/mukta/files/mukta-devanagari-${w}-normal.woff2`); font(`@fontsource/noto-sans-telugu/files/noto-sans-telugu-telugu-${w}-normal.woff2`) }
for (const lang of Object.keys(texts)) {
  page(lang, 'index.html', { title: texts[lang].home.title, active: 'index.html', body: home })
  page(lang, 'about.html', { title: texts[lang].about.title, active: 'about.html', body: about })
  page(lang, 'guide.html', { title: texts[lang].guide.title, active: 'guide.html', body: guide })
  for (const g of Object.keys(GUIDES)) page(lang, `guides/${g}.html`, { title: `${texts[lang].roles[g].name} ${texts[lang].ui.handbook}`, active: 'guide.html', body: role(g), wide: true, phone: g === 'driver' })
}
console.log(`Website made in site/dist, in ${Object.keys(texts).length} languages.`)
