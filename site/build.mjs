// Makes the website in dist/: plain HTML files that any web server can give out.
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import * as icons from 'lucide-react'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { APP_URL, CONTACT, CONTACT_IS_REAL, LANGUAGES, NAME, NAME_PARTS } from './config.mjs'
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
<link rel="icon" href="${up}assets/favicon.ico" sizes="any">
<link rel="apple-touch-icon" href="${up}assets/apple-touch-icon.png">${file === 'install.html' ? `\n<link rel="manifest" href="${safe(APP_URL)}manifest.webmanifest">` : ''}
<link rel="stylesheet" href="${up}assets/style.css">
<script src="${up}assets/who.js"></script>
<script src="${up}assets/site.js" defer></script>
</head>
<body${wide ? ' class="wide"' : ''}${phone ? ' data-auto="phone"' : ''}>
<a class="skip" href="#main">${x.ui.skip}</a>
<header class="top"><div class="in">
<a class="brand" href="${own}index.html"><img src="${up}assets/symbol.webp" alt="" width="46" height="37"><span><b>${safe(NAME_PARTS[0])}<i>${safe(NAME_PARTS[1])}</i></b><small>${x.ui.tagline}</small></span></a>
<button class="menu" aria-expanded="false" aria-controls="nav">${icon('Menu')}<span>${x.ui.menu}</span></button>
<nav id="nav">${nav.map(([f, t]) => `<a href="${own}${f}"${f === active ? ' aria-current="page"' : ''}>${t}</a>`).join('')}<a class="public" href="${own}contact.html"${active === 'contact.html' ? ' aria-current="page"' : ''}>${x.ui.contact}</a>
<a class="button main public" href="${own}demo.html">${x.ui.book}</a><a class="button go" href="${safe(APP_URL)}">${x.ui.app}${icon('ArrowUpRight')}</a>
<span class="langs" role="group" aria-label="${x.ui.language}">${icon('Languages')}${Object.keys(texts).map((l) => `<a href="${to(l)}" lang="${l}" data-lang="${l}"${l === lang ? ' aria-current="true"' : ''}>${LANGUAGES[l]}</a>`).join('')}</span></nav>
</div></header>
<main id="main">
${body({ x, up, own, to, pic: (f) => `${up}assets/pictures/${f}` })}
</main>${['index.html', 'about.html', 'guide.html'].includes(file) ? `\n${invite(x, own)}` : ''}
<footer><div class="in">
<div><img class="logo" src="${up}assets/logo.webp" alt="${safe(NAME)}" width="190" height="55" loading="lazy"><p>${x.ui.tagline}. ${x.ui.footer}</p><p>© ${new Date().getFullYear()} ${safe(NAME)}</p></div>
<div><b>${x.ui.pages}</b>${nav.map(([f, t]) => `<a href="${own}${f}">${t}</a>`).join('')}<a href="${own}install.html">${x.install.ui}</a><a href="${safe(APP_URL)}">${x.ui.app}</a></div>
<div class="public"><b>${x.ui.contact}</b><a href="tel:${CONTACT.phone.replaceAll(' ', '')}">${CONTACT.phone}</a><a href="mailto:${CONTACT.email}">${CONTACT.email}</a><a href="${own}contact.html">${x.contact.formH}</a><a href="${own}demo.html">${x.ui.book}</a></div>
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
const roles = (x, own) => `<ul class="cards roles">${Object.entries(GUIDES).map(([g, { icon: i, topics }], n) => `<li><a href="${own}guides/${g}.html">${tile(i, n % 6)}<h3>${x.roles[g].name}</h3><p>${x.roles[g].does}</p><small><span>${topics.length} ${x.ui.topics}</span><b>${x.ui.open} ${icon('ArrowRight')}</b></small></a></li>`).join('')}</ul>`

const buttons = (x, own, more = '') => `<p class="buttons"><a class="button main public" href="${own}demo.html">${icon('CalendarCheck')}${x.ui.book}</a><a class="button go" href="${safe(APP_URL)}">${x.ui.app}</a><a class="button" href="${own}guide.html">${icon('BookOpen')}${x.ui.guides}</a>${more}</p>`
const head = (d, cls = '') => `<header class="head ${cls}">${d.pill ? `<span class="pill">${d.pill}</span>` : ''}<h2>${d.h}</h2>${d.p ? `<p class="lead">${d.p}</p>` : ''}</header>`
/** Stays at the bottom of the window until the end of the page. On the guides, people who use the app do not see it. */
const invite = (x, own) => `<aside class="invite public" aria-label="${x.ui.book}"><div class="in"><p><b>${x.invite.h}</b><span>${x.invite.p}</span></p><a class="button main" href="${own}demo.html">${icon('CalendarCheck')}${x.ui.book}</a><button aria-label="${x.invite.close}" hidden>${icon('X')}</button></div></aside>`
/** Buttons that show one of several panels. Without JavaScript every panel is shown. */
const tabs = (names, panels, label) => `<div class="tabs" data-tabs><div role="group" aria-label="${safe(label)}">${names.map((n, i) => `<button aria-pressed="${i === 0}">${n}</button>`).join('')}</div>${panels.map((p) => `<div class="panel">${p}</div>`).join('')}</div>`
const rupees = (n) => `₹${n.toLocaleString('en-IN')}`

const home = ({ x, own, pic }) => {
  const h = x.home
  const { demo: ride } = h.bus
  const { mark, fee, leave } = h.demo
  const side = (title, body) => `<section><h3>${title}</h3>${body}</section>`
  const status = (name, a, b) => `<p class="state"><span>${name}</span><b class="off">${a}</b><b class="on">${b}</b></p>`
  const demos = [
    `<p>${mark.p}</p><div class="sides" data-mark data-alert="${safe(mark.alert)}">${side(mark.left, `<ul class="roll">${[1, 2, 3, 4, 5].map((n) => `<li><button aria-pressed="false"><span>${mark.student} ${n}</span><b class="off">${mark.present}</b><b class="on">${mark.absent}</b></button></li>`).join('')}</ul>`)}${side(mark.right, `<ul class="news" aria-live="polite"><li class="none">${mark.none}</li></ul>`)}</div>`,
    `<p>${fee.p}</p><div class="sides" data-fee data-due="9500" data-balance="125000" data-receipt="82">${side(fee.left, `<p class="pays">${[2000, 5000, 9500].map((n) => `<button data-pay="${n}">${fee.pay.replace('{n}', rupees(n))}</button>`).join('')}<button data-again hidden>${fee.again}</button></p>`)}${side(fee.right, `<dl aria-live="polite"><div><dt>${fee.receipt}</dt><dd data-of="receipt" data-none="${safe(fee.none)}">${fee.none}</dd></div><div><dt>${fee.due}</dt><dd data-of="due">${rupees(9500)}</dd></div><div><dt>${fee.balance}</dt><dd data-of="balance">${rupees(125000)}</dd></div></dl>`)}</div>`,
    `<p>${leave.p}</p><div class="sides" data-leave>${side(leave.left, `<p class="pays"><button class="off">${leave.send}</button><button class="on">${leave.cancel}</button></p>`)}${side(leave.right, `<div aria-live="polite">${status(leave.teacher, leave.none, leave.on)}${status(leave.driver, leave.none, leave.on)}</div>`)}</div>`,
  ]
  const first = (id, kind) => pictures[id][0][kind][0]
  const pages = [['home', 'computer'], ['my-sections', 'computer'], ['accounts', 'computer'], ['trip-daily', 'phone'], ['child', 'phone'], ['mine-timetable', 'computer']]
  return `<section class="hero"><div><span class="pill">${h.pill}</span><h1>${h.h1}</h1><p>${h.p}</p>${buttons(x, own)}</div>
<figure class="pair"><div class="screen">${shot(pictures.home[0].computer, pic, x.ui.alt).replace(' loading="lazy"', '')}</div><div class="screen phone">${shot(pictures.child[0].phone, pic, x.ui.alt).replace(' loading="lazy"', '')}</div><figcaption>${h.caption}</figcaption></figure></section>
<ul class="facts">${h.facts.map(([n, t]) => `<li><b>${n}</b><span>${t}</span></li>`).join('')}</ul>
<section class="note phones">${tile('Smartphone', 1)}<div><h2>${x.install.homeH}</h2><p>${x.install.homeP}</p><p class="buttons"><a class="button" href="${own}install.html">${icon('QrCode')}${x.install.ui}</a></p></div></section>
<section class="box">${head(h.demo, 'middle')}${tabs(h.demo.tabs, demos, h.demo.h)}</section>
<section class="box">${head(h.start, 'middle')}
<div class="needs"><p><span>${h.start.needs}:</span>${h.start.chips.map((c, i) => `<b>${i + 1}. ${c}</b>`).join('')}</p><small>${h.start.note}</small></div>
${cards(h.start.cards, ['Table', 'QrCode', 'UsersRound'])}</section>
<section class="box">${head(h.bus, 'middle')}
<ol class="how">${h.bus.steps.map((t) => `<li>${t}</li>`).join('')}</ol>
<div class="ride" data-ride data-eta="${safe(ride.eta)}" data-here="${safe(ride.here)}" data-live="${safe(ride.live)}" data-done="${safe(ride.done)}" data-again="${safe(ride.again)}" data-first="${safe(ride.first)}" data-next="${safe(ride.next)}"><header><b>${icon('Bus')}${ride.route}</b><span class="live">${ride.wait}</span><span class="eta"></span><button class="main button" hidden>${icon('Play')}<span>${ride.start}</span></button></header>
<ol>${ride.stops.map((s, i) => `<li${i === 2 ? ' class="mine"' : ''}><i></i><b>${s}</b>${i === 2 ? `<small>${ride.mine}</small>` : ''}</li>`).join('')}</ol><div class="told"><h3>${icon('Bell')}${ride.alerts}</h3><ul class="news" aria-live="polite"><li class="none">${ride.none}</li></ul></div></div>
${cards(h.bus.cards, ['Smartphone', 'MapPin', 'Building2'])}<p class="tip important">${icon('Info')}<span><b>${x.ui.note}:</b> ${h.bus.note}</span></p></section>
<section id="does">${head(h.does, 'middle')}${cards(h.does.cards, ['CalendarCheck', 'ReceiptIndianRupee', 'MessageSquare', 'CalendarRange', 'FilePenLine', 'Award', 'Network', 'ArrowUpRight'])}</section>
<section class="box">${head(h.access, 'middle')}${tabs(h.access.roles.map(([n]) => n), h.access.roles.map(([n, t], i) => `<p>${t}</p><div class="screen ${pages[i][1]}">${shot([first(...pages[i])], pic, `${x.ui.alt}: ${n}`)}</div>`), h.access.h)}</section>
<section>${head(h.compare, 'middle')}<div class="scroll"><table><thead><tr>${h.compare.cols.map((c) => `<th scope="col">${c}</th>`).join('')}</tr></thead><tbody>${h.compare.rows.map((r) => `<tr><th scope="row">${r[0]}</th><td data-label="${h.compare.cols[1]}">${r[1]}</td><td data-label="${h.compare.cols[2]}">${icon('Check')}<span>${r[2]}</span></td></tr>`).join('')}</tbody></table></div></section>
<section>${head(h.learn, 'middle')}<ul class="cards roles">${h.learn.cards.map(([t, p, a], i) => `<li><a href="${[`${own}about.html`, `${own}guide.html`, safe(APP_URL)][i]}">${tile(['Info', 'BookOpen', 'LogIn'][i], i)}<h3>${t}</h3><p>${p}</p><small><b>${a} ${icon('ArrowRight')}</b></small></a></li>`).join('')}</ul></section>`
}

const about = ({ x, own, pic }) => {
  const a = x.about
  return `<section class="intro middle"><span class="pill">${a.pill}</span><h1>${a.h1}</h1><p class="lead">${a.p}</p><ol class="flow">${a.flow.map((f) => `<li>${f}</li>`).join(`<li aria-hidden="true">${icon('ArrowRight')}</li>`)}</ol><div class="screen">${shot(pictures.boards[0].computer, pic, x.ui.alt)}</div></section>
<section class="purpose"><h2>${a.whyH}</h2><div>${a.why.map((p) => `<p>${p}</p>`).join('')}</div></section>
<section id="areas">${head({ h: a.areasH, p: a.areasP })}${cards(a.areas, ['UserPlus', 'CalendarCheck', 'ReceiptIndianRupee', 'FilePenLine', 'Award', 'MessageSquare', 'CalendarRange', 'Bus', 'GraduationCap', 'ShieldCheck'])}</section>
<section class="box"><h2>${a.yearH}</h2><ol class="year">${a.year.map(([h, p]) => `<li><h3>${h}</h3><p>${p}</p></li>`).join('')}</ol></section>
<section id="safe"><h2>${a.safeH}</h2>${cards(a.safe, ['School', 'Eye', 'Lock', 'ReceiptText', 'History', 'LifeBuoy', 'KeyRound'])}</section>
<section class="note">${tile('Info', 4)}<div><h2>${a.notH}</h2><ul class="dots">${a.not.map((p) => `<li>${p}</li>`).join('')}</ul></div></section>
<section class="end"><h2>${a.endH}</h2><p class="lead">${a.endP}</p><p class="buttons"><a class="button" href="${own}guide.html">${icon('BookOpen')}${x.ui.guides}</a></p></section>`
}

/** A box of a form, with the message that shows when it is filled in wrongly. */
const field = (x, name, { label, need = true, area, more = '' }) => {
  const [own, wrong] = x.form[name]
  const about = `id="${name}" name="${name}" aria-describedby="${name}-wrong"${need ? ' required' : ''} ${more}`
  return `<p class="field${area ? ' full' : ''}"><label for="${name}">${label ?? own}${need ? '' : ` <small>(${x.form.optional})</small>`}</label>${area ? `<textarea rows="4" maxlength="1000" ${about}></textarea>` : `<input maxlength="120" ${about}>`}<small class="wrong" id="${name}-wrong" hidden>${wrong}</small></p>`
}
const person = (x, email) => `${field(x, 'name', { more: 'autocomplete="name"' })}${field(x, 'phone', { more: 'type="tel" inputmode="tel" autocomplete="tel" pattern="[+]?[0-9][0-9 \\-]{8,16}"' })}${field(x, 'email', { need: email, more: 'type="email" autocomplete="email"' })}`
const ending = (x, send) => `<p class="trap" aria-hidden="true"><label>Website <input name="website" tabindex="-1" autocomplete="off"></label></p><p class="full problem" role="alert" hidden></p><p class="full send"><button class="button main">${send}</button><small>${x.form.use}</small></p>`
/** What site.js needs to send a form and to say how it went. */
const sends = (x, kind) => `class="form" novalidate data-send="${safe(APP_URL)}api/public/enquiries" data-kind="${kind}" data-sending="${safe(x.form.sending)}" data-many="${safe(x.form.many)}" data-failed="${safe(x.form.failed)}"`
const done = (d, more = '') => `<div class="done" tabindex="-1" hidden>${icon('CircleCheck')}<h2>${d.doneH}</h2>${more}<p>${d.doneP}</p></div>`
const reach = (x) => { const c = x.contact; return `<dl class="reach"><div>${tile('Phone', 1)}<dt>${c.call}</dt><dd><a href="tel:${CONTACT.phone.replaceAll(' ', '')}">${CONTACT.phone}</a></dd></div><div>${tile('Mail', 2)}<dt>${c.write}</dt><dd><a href="mailto:${CONTACT.email}">${CONTACT.email}</a></dd></div><div>${tile('MapPin', 3)}<dt>${c.visit}</dt><dd>${safe(CONTACT.address)}</dd></div><div>${tile('Clock', 4)}<dt>${c.hours[0]}</dt><dd>${c.hours[1]}</dd></div></dl>` }

const contact = ({ x, own }) => {
  const c = x.contact
  return `<section class="intro middle"><h1>${c.h1}</h1><p class="lead">${c.p}</p></section>
<div class="contact"><section class="box"><form ${sends(x, 'message')}><h2 class="full">${c.formH}</h2>
<fieldset class="full kinds"><legend>${c.aboutH}</legend>${c.kinds.map(([h, p], i) => `<label><input type="radio" name="topic" value="${['new', 'support', 'partner'][i]}"${i ? '' : ' checked'}><span><b>${h}</b><small>${p}</small></span></label>`).join('')}</fieldset>
${person(x, false)}${field(x, 'school', { need: false, more: 'autocomplete="organization"' })}${field(x, 'message', { label: c.message, area: true })}${ending(x, c.send)}</form>${done(c)}<noscript><p class="tip important">${x.form.noScript}</p></noscript></section>
<aside><section><h2>${c.quickH}</h2>${reach(x)}</section><section class="see"><h2>${c.demoH}</h2><p>${c.demoP}</p><a class="button" href="${own}demo.html">${icon('CalendarCheck')}${x.ui.book}</a></section></aside></div>`
}

const demo = ({ x, own }) => {
  const d = x.demo
  return `<div class="booking" data-booking="${safe(APP_URL)}api/public/demo-times" data-none="${safe(d.none)}" data-failed="${safe(x.form.failed)}" data-taken="${safe(d.taken)}">
<section class="what"><h1>${d.h1}</h1><p>${d.p}</p><ul>${['Clock', 'Video', 'Globe'].map((i, n) => `<li>${icon(i)}<span>${n ? d.facts[n] : d.facts[0].replace('{n}', '<span data-minutes>30</span>')}</span></li>`).join('')}</ul><h2>${d.seeH}</h2><ul>${d.see.map((s) => `<li>${icon('Check')}<span>${s}</span></li>`).join('')}</ul></section>
<section class="act"><ol class="stage">${d.steps.map((s, i) => `<li${i ? '' : ' aria-current="step"'}><b>${i + 1}</b><span>${s}</span></li>`).join('')}</ol>
<p class="problem" role="alert" data-word hidden></p>
<div data-stage="0"><p class="wait" role="status">${d.loading}</p><div class="when" hidden><div><h2 id="day-h">${d.dayH}</h2><div class="month"><button type="button" aria-label="${safe(d.before)}">${icon('ChevronLeft')}</button><b aria-live="polite"></b><button type="button" aria-label="${safe(d.after)}">${icon('ChevronRight')}</button></div><div class="days" role="group" aria-labelledby="day-h"></div></div>
<div class="free"><h2 id="time-h">${d.timeH}</h2><p data-day>${d.pick}</p><div class="times" role="group" aria-labelledby="time-h"></div><button type="button" class="button main" data-next disabled>${d.next}</button></div></div><p class="other">${x.contact.call}: <a href="tel:${CONTACT.phone.replaceAll(' ', '')}">${CONTACT.phone}</a> <a href="${own}contact.html">${x.ui.contact}</a></p></div>
<div data-stage="1" hidden><p class="chosen">${icon('CalendarCheck')}<span><small>${d.chosen}</small><b data-chosen></b></span><button type="button" data-back>${d.change}</button></p>
<form ${sends(x, 'demo')}><h2 class="full" tabindex="-1">${d.detailsH}</h2>${person(x, true)}${field(x, 'school', { more: 'autocomplete="organization"' })}${field(x, 'city', { more: 'autocomplete="address-level2"' })}${field(x, 'message', { label: d.message, area: true, need: false })}${ending(x, d.send)}</form></div>
${done(d, '<p><b data-chosen></b></p>')}<noscript><p class="tip important">${x.form.noScript}</p>${reach(x)}</noscript></section></div>`
}

/** How to put the app on a phone. `site.js` picks the tab of this phone, shows the button where the browser allows it, and draws the code. */
const install = ({ x, to }) => {
  const i = x.install
  const steps = (list, signs) => `<ol class="taps">${list.map((t, n) => `<li>${tile(signs[n], n + 1)}<p><b>${n + 1}.</b> ${rich(t)}</p></li>`).join('')}</ol>`
  return `<section class="intro middle"><h1>${i.h1}</h1><p class="lead">${i.p}</p><p class="buttons speak">${Object.keys(texts).map((l) => `<a class="button" href="${to(l)}" lang="${l}" data-lang="${l}"${texts[l] === x ? ' aria-current="true"' : ''}>${LANGUAGES[l]}</a>`).join('')}</p></section>
<div class="install"><section class="box how-to">${tabs(['Android', 'iPhone'], [
    `<p class="big" hidden data-add><button class="button main">${icon('Download')}${i.add}</button></p><p class="tip" role="status" hidden data-added>${icon('CircleCheck')}<span>${i.added}</span></p><p hidden data-by>${i.by}</p>${steps(i.android, ['EllipsisVertical', 'SquarePlus', 'Check'])}`,
    `<p>${i.apple}</p>${steps(i.iphone, ['Ellipsis', 'Share', 'SquarePlus', 'Check'])}`,
  ], i.which)}<p class="tip">${icon('LogIn')}<span>${i.after}</span></p><p class="tip important">${icon('Info')}<span>${i.other}</span></p></section>
<section class="box code" hidden data-code><h2>${i.qrH}</h2><p>${i.qrP}</p><div class="poster"><img src="${x === texts.en ? '' : '../'}assets/logo.webp" alt="${safe(NAME)}" width="260" height="75"><p>${i.scan}</p><div class="qr"></div><small></small></div><p class="buttons"><button class="button print">${icon('Printer')}${i.print}</button></p></section></div>`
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
for (const f of ['style.css', 'site.js', 'who.js']) cpSync(here(`./${f}`), new URL(`assets/${f}`, DIST))
for (const f of ['favicon.ico', 'apple-touch-icon.png', 'symbol.webp', 'logo.webp']) cpSync(here(`../web/public/${f}`), new URL(`assets/${f}`, DIST))
cpSync(here('./pictures/'), new URL('assets/pictures/', DIST), { recursive: true })
cpSync(new URL(import.meta.resolve('uqr')), new URL('assets/uqr.mjs', DIST))
const font = (name) => cpSync(new URL(import.meta.resolve(name)), new URL(`assets/fonts/${name.split('/').at(-1)}`, DIST))
for (const part of ['latin', 'latin-ext']) font(`@fontsource-variable/inter/files/inter-${part}-wght-normal.woff2`)
for (const w of [400, 700]) { font(`@fontsource/noto-sans-devanagari/files/noto-sans-devanagari-devanagari-${w}-normal.woff2`); font(`@fontsource/noto-sans-telugu/files/noto-sans-telugu-telugu-${w}-normal.woff2`) }
for (const lang of Object.keys(texts)) {
  page(lang, 'index.html', { title: texts[lang].home.title, active: 'index.html', body: home })
  page(lang, 'about.html', { title: texts[lang].about.title, active: 'about.html', body: about })
  page(lang, 'guide.html', { title: texts[lang].guide.title, active: 'guide.html', body: guide })
  page(lang, 'install.html', { title: texts[lang].install.title, active: 'install.html', body: install })
  page(lang, 'contact.html', { title: texts[lang].contact.title, active: 'contact.html', body: contact })
  page(lang, 'demo.html', { title: texts[lang].demo.title, active: 'demo.html', body: demo })
  for (const g of Object.keys(GUIDES)) page(lang, `guides/${g}.html`, { title: `${texts[lang].roles[g].name} ${texts[lang].ui.handbook}`, active: 'guide.html', body: role(g), wide: true, phone: g === 'driver' })
}
console.log(`Website made in site/dist, in ${Object.keys(texts).length} languages.`)
if (!CONTACT_IS_REAL) console.warn('The phone number or the address on the website is still a placeholder. Change CONTACT in site/config.mjs before the public sees it.')
