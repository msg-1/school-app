// Works without this file too: it only adds comfort.
const store = { get: (k) => { try { return localStorage.getItem(k) } catch { return null } }, set: (k, v) => { try { localStorage.setItem(k, v) } catch { /* storage is off */ } } }
const all = (css) => [...document.querySelectorAll(css)]

// The app sends people here with the page they were on, such as #/students/123.
const from = location.hash.startsWith('#/') ? location.hash.slice(1) : null
const lang = store.get('lang')
const other = lang && lang !== document.documentElement.lang && document.querySelector(`[data-lang="${lang}"]`)
if (from !== null && other) location.replace(other.href + location.hash)
else if (from !== null) {
  const topic = all('[data-page]').find((a) => a.dataset.page === from.match(/^\/(my\/)?[^/?]*/)[0].replace(/(.)\/$/, '$1'))
  if (topic) { history.replaceState(null, '', `#${topic.id}`); topic.scrollIntoView() }
}
for (const a of all('[data-lang]')) a.addEventListener('click', () => { store.set('lang', a.dataset.lang); a.href = a.href.split('#')[0] + location.hash })

const button = document.querySelector('.menu')
button.addEventListener('click', () => { const open = button.getAttribute('aria-expanded') !== 'true'; button.setAttribute('aria-expanded', open); document.body.classList.toggle('open', open) })

// The bar about a live demo. Once closed, it stays away until the browser is closed.
const close = document.querySelector('.invite button')
if (close) { close.hidden = false; close.addEventListener('click', () => { document.documentElement.classList.add('no-invite'); try { sessionStorage.setItem('no-invite', 'yes') } catch { /* storage is off */ } }) }

// Buttons that show one of several panels.
for (const box of all('[data-tabs]')) {
  const [bar, ...panels] = box.children
  const pick = (n) => { [...bar.children].forEach((b, i) => b.setAttribute('aria-pressed', i === n)); panels.forEach((p, i) => { p.hidden = i !== n }) }
  // How to add the app starts with the kind of phone in the hand. An iPad says that it is a Mac.
  pick(box.closest('.install') && (/iPhone|iPad|iPod/.test(navigator.userAgent) || (/Mac/.test(navigator.userAgent) && navigator.maxTouchPoints > 1)) ? 1 : 0);
  [...bar.children].forEach((b, i) => b.addEventListener('click', () => pick(i)))
}

// Putting the app on a phone.
const code = document.querySelector('[data-code]')
if (code) {
  const [add, added, by] = ['add', 'added', 'by'].map((n) => document.querySelector(`[data-${n}]`))
  const offer = () => { add.hidden = by.hidden = !window.canAdd }
  addEventListener('can-add', offer)
  offer()
  add.querySelector('button').addEventListener('click', async () => { const ask = window.canAdd; window.canAdd = null; await ask?.prompt(); offer() })
  addEventListener('appinstalled', () => { window.canAdd = null; offer(); added.hidden = false })
  const link = location.origin + location.pathname
  import(new URL('uqr.mjs', document.querySelector('script[src$="site.js"]').src)).then(({ renderSVG }) => {
    code.querySelector('.qr').innerHTML = renderSVG(link)
    code.querySelector('small').textContent = link.replace(/^https?:\/\//, '')
    code.hidden = false
  })
  // On a computer the code comes first, because the app goes on the phone.
  if (!matchMedia('(pointer: coarse)').matches) code.parentElement.prepend(code)
}

// The demonstration on the home page. Nothing here is real or sent anywhere.
const news = (list, text) => { const li = document.createElement('li'); li.textContent = text; list.append(li); return li }
const mark = document.querySelector('[data-mark]')
if (mark) for (const b of mark.querySelectorAll('button')) {
  let told
  b.addEventListener('click', () => {
    const on = b.getAttribute('aria-pressed') !== 'true'
    b.setAttribute('aria-pressed', on)
    if (on) told = news(mark.querySelector('.news'), mark.dataset.alert.replace('{n}', b.querySelector('span').textContent)); else told.remove()
  })
}
const fee = document.querySelector('[data-fee]')
if (fee) {
  const start = { due: +fee.dataset.due, balance: +fee.dataset.balance, receipt: +fee.dataset.receipt }
  let now = { ...start, paid: 0 }
  const show = () => {
    for (const d of fee.querySelectorAll('[data-of]')) {
      const text = d.dataset.of !== 'receipt' ? `₹${now[d.dataset.of].toLocaleString('en-IN')}` : now.paid ? String(now.receipt - 1).padStart(5, '0') : d.dataset.none
      if (d.textContent !== text) { d.textContent = text; d.classList.remove('changed'); void d.offsetWidth; d.classList.add('changed') }
    }
    for (const b of fee.querySelectorAll('[data-pay]')) b.disabled = +b.dataset.pay > now.due
    fee.querySelector('[data-again]').hidden = !now.paid
  }
  for (const b of fee.querySelectorAll('[data-pay]')) b.addEventListener('click', () => { const n = +b.dataset.pay; now = { due: now.due - n, balance: now.balance + n, receipt: now.receipt + 1, paid: now.paid + n }; show() })
  fee.querySelector('[data-again]').addEventListener('click', () => { now = { ...start, paid: 0 }; show() })
}
const leave = document.querySelector('[data-leave]')
if (leave) for (const b of leave.querySelectorAll('button')) b.addEventListener('click', () => { leave.classList.toggle('sent'); [...leave.querySelectorAll('button')].find((x) => x !== b).focus() })

const ride = document.querySelector('[data-ride]')
if (ride) {
  const [go, stops, list, status, eta] = [ride.querySelector('button'), [...ride.querySelectorAll('ol li')], ride.querySelector('.news'), ride.querySelector('.live'), ride.querySelector('.eta')]
  const { dataset: say } = ride
  const minutes = (n) => { eta.textContent = say.eta.replace('{n}', n) }
  // The bus leaves the first stop, passes the second, and reaches the parent's own stop and the school.
  const steps = [
    () => { ride.classList.add('running'); status.textContent = say.live; stops[0].className = 'done left'; minutes(8); news(list, say.first) },
    () => { stops[1].className = 'done left'; minutes(4); news(list, say.next) },
    () => { stops[2].className = 'mine done left'; eta.textContent = say.here },
    () => { stops[3].className = 'done'; ride.classList.replace('running', 'ended'); status.textContent = say.done; eta.textContent = ''; go.disabled = false; go.querySelector('span').textContent = say.again },
  ]
  go.hidden = false
  go.addEventListener('click', () => {
    go.disabled = true
    ride.classList.remove('ended')
    stops.forEach((s, i) => { s.className = i === 2 ? 'mine' : '' })
    for (const li of list.querySelectorAll('li:not(.none)')) li.remove()
    steps.forEach((step, i) => setTimeout(step, i * 1700))
  })
}

const views = all('[data-view]')
const show = (v) => { document.body.dataset.pictures = v; for (const b of views) b.setAttribute('aria-pressed', b.dataset.view === v) }
if (views.length) show(store.get('pictures') ?? 'auto')
for (const b of views) b.addEventListener('click', () => { show(b.dataset.view); store.set('pictures', b.dataset.view) })
document.querySelector('.print')?.addEventListener('click', () => { for (const i of all('img')) i.loading = 'eager'; Promise.all(all('img').map((i) => i.decode().catch(() => {}))).then(() => print()) })

// A step shows its own place in the picture, and dims the others.
for (const step of all('[data-step]')) {
  const topic = step.closest('article')
  const point = (on) => { topic.classList.toggle('pointed', on); for (const s of topic.querySelectorAll('.spot')) s.classList.toggle('on', on && s.dataset.at === step.dataset.step); for (const s of topic.querySelectorAll('[data-step]')) s.setAttribute('aria-pressed', on && s === step) }
  step.tabIndex = 0
  step.setAttribute('role', 'button')
  step.addEventListener('mouseenter', () => point(true))
  // After a tap the page moves away from under the mouse, so the chosen step stays marked.
  step.addEventListener('mouseleave', () => { if (document.activeElement !== step) point(false) })
  step.addEventListener('focus', () => point(true))
  step.addEventListener('blur', () => point(false))
  const go = () => { point(true); const spot = [...topic.querySelectorAll('.spot.on')].find((s) => s.offsetParent); const r = spot?.getBoundingClientRect(); if (r && (r.top < 90 || r.bottom > innerHeight)) spot.scrollIntoView({ block: 'center', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' }) }
  step.addEventListener('click', go)
  step.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); go() } })
}

// Marks the topic being read in the list beside it.
const links = new Map(all('.guide aside a').map((a) => [a.hash.slice(1), a]))
const list = document.querySelector('.guide aside details')
// On a small screen the list starts closed, and closes again after a choice.
if (list && matchMedia('(max-width: 66rem)').matches) { list.open = false; list.addEventListener('click', (e) => { if (e.target.closest('a')) list.open = false }) }
if (links.size) {
  const seen = new Set()
  const watch = new IntersectionObserver((list) => {
    for (const e of list) e.isIntersecting ? seen.add(e.target.id) : seen.delete(e.target.id)
    const now = [...links.keys()].find((id) => seen.has(id))
    if (!now) return
    for (const a of links.values()) a.removeAttribute('aria-current')
    const a = links.get(now), box = a.closest('nav')
    a.setAttribute('aria-current', 'true')
    if (a.offsetTop < box.scrollTop || a.offsetTop > box.scrollTop + box.clientHeight - 60) box.scrollTop = a.offsetTop - 80
  }, { rootMargin: '-15% 0px -60% 0px' })
  for (const id of links.keys()) watch.observe(document.getElementById(id))
}

// The contact form and the booking of a live demo.
const words = document.documentElement.lang
const say = (box, text) => { box.textContent = text ?? ''; box.hidden = !text }
/** Shows only what is wrong, and returns the first wrong box. */
const check = (form, refused = []) => {
  const wrong = [...form.querySelectorAll('.field :is(input, textarea)')].filter((i) => {
    if (i.required) i.value = i.value.trimStart()
    const bad = !i.checkValidity() || refused.includes(i.name)
    i.setAttribute('aria-invalid', bad)
    form.querySelector(`#${i.name}-wrong`).hidden = !bad
    return bad
  })
  wrong[0]?.focus()
  return !wrong.length
}
/** Sends the form. `more` adds what is not in it, and `lost` runs when the time was taken by someone else. */
const sending = (form, finish, more = () => ({}), lost) => {
  const problem = form.querySelector('.problem'), button = form.querySelector('.send button'), name = button.textContent
  form.addEventListener('input', (e) => { if (e.target.getAttribute('aria-invalid') === 'true' && e.target.checkValidity()) { e.target.setAttribute('aria-invalid', false); form.querySelector(`#${e.target.name}-wrong`).hidden = true } })
  form.addEventListener('submit', async (e) => {
    e.preventDefault()
    say(problem)
    if (button.disabled || !check(form)) return
    button.disabled = true
    button.textContent = form.dataset.sending
    try {
      const r = await fetch(form.dataset.send, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ kind: form.dataset.kind, ...Object.fromEntries(new FormData(form)), ...more() }) })
      if (r.ok) return finish()
      if (r.status === 409 && lost) return lost()
      const fields = Object.keys((await r.json().catch(() => ({}))).fields ?? {})
      if (r.status !== 400 || check(form, fields)) say(problem, r.status === 429 ? form.dataset.many : form.dataset.failed)
    } catch { say(problem, form.dataset.failed) } finally { button.disabled = false; button.textContent = name }
  })
}
const finished = (box, hide) => { hide.hidden = true; const d = box.querySelector('.done'); d.hidden = false; d.focus(); d.scrollIntoView({ block: 'center' }) }

const letter = document.querySelector('.contact form')
if (letter) sending(letter, () => finished(letter.parentElement, letter))

const booking = document.querySelector('[data-booking]')
if (booking) {
  const find = (css) => booking.querySelector(css)
  const [word, wait, when, title, grid, times, next, form] = ['[data-word]', '.wait', '.when', '.month b', '.days', '.times', '[data-next]', 'form'].map(find)
  const [back, forward] = booking.querySelectorAll('.month button')
  const locale = `${words}-IN`
  const at = (iso) => new Date(`${iso}T00:00:00Z`)
  const said = (d, how) => d.toLocaleDateString(locale, { timeZone: 'UTC', ...how })
  const full = (iso) => said(at(iso), { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })
  const clock = (t) => new Date(`2000-01-01T${t}:00Z`).toLocaleTimeString(locale, { timeZone: 'UTC', hour: 'numeric', minute: '2-digit', hour12: true })
  let free = new Map(), month, day, time
  const button = (text, on, pressed, name) => { const b = document.createElement('button'); b.type = 'button'; b.textContent = text; b.setAttribute('aria-pressed', pressed); if (name) b.setAttribute('aria-label', name); b.addEventListener('click', on); return b }
  const stage = (n) => {
    for (const s of booking.querySelectorAll('[data-stage]')) s.hidden = +s.dataset.stage !== n
    booking.querySelectorAll('.stage li').forEach((li, i) => { li.classList.toggle('past', i < n); i === n ? li.setAttribute('aria-current', 'step') : li.removeAttribute('aria-current') })
  }
  const draw = () => {
    const first = at(`${month}-01`), months = [...free.keys()].map((d) => d.slice(0, 7))
    title.textContent = said(first, { month: 'long', year: 'numeric' })
    back.disabled = month <= months[0]
    forward.disabled = month >= months.at(-1)
    grid.replaceChildren(...Array.from({ length: 7 }, (_, i) => { const s = document.createElement('small'); s.setAttribute('aria-hidden', true); s.textContent = said(new Date(Date.UTC(2023, 0, 1 + i)), { weekday: 'short' }); return s }))
    const last = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0)).getUTCDate()
    for (let n = 1; n <= last; n++) {
      const iso = `${month}-${String(n).padStart(2, '0')}`
      const b = button(n, () => { day = iso; time = null; draw(); drawTimes(); grid.querySelector('[aria-pressed=true]').focus() }, iso === day, full(iso))
      b.disabled = !free.has(iso)
      if (n === 1) b.style.gridColumnStart = first.getUTCDay() + 1
      grid.append(b)
    }
  }
  const drawTimes = () => {
    if (day) find('[data-day]').textContent = full(day)
    times.replaceChildren(...(free.get(day) ?? []).map((t) => button(clock(t), () => { time = t; say(word); drawTimes(); times.querySelector('[aria-pressed=true]').focus() }, t === time)))
    next.disabled = !time
  }
  const load = async (note) => {
    try {
      const r = await fetch(booking.dataset.booking)
      if (!r.ok) throw r
      const { days, minutes } = await r.json()
      find('[data-minutes]').textContent = minutes
      free = new Map(days.map((d) => [d.on, d.times]))
      if (!free.has(day)) day = null
      time = null
      wait.hidden = true
      when.hidden = !days.length
      say(word, note ?? (days.length ? '' : booking.dataset.none))
      if (days.length) { month = (day ?? days[0].on).slice(0, 7); draw(); drawTimes() }
    } catch { wait.hidden = true; say(word, booking.dataset.failed) }
  }
  const move = (n) => { const d = at(`${month}-01`); d.setUTCMonth(d.getUTCMonth() + n); month = d.toISOString().slice(0, 7); draw() }
  back.addEventListener('click', () => move(-1))
  forward.addEventListener('click', () => move(1))
  next.addEventListener('click', () => { for (const c of booking.querySelectorAll('[data-chosen]')) c.textContent = `${full(day)}, ${clock(time)}`; stage(1); form.querySelector('h2').focus() })
  find('[data-back]').addEventListener('click', () => { stage(0); times.querySelector('[aria-pressed=true]')?.focus() })
  sending(form, () => { stage(2); finished(booking, find('[data-stage="1"]')) }, () => ({ on: day, at: time }), () => { stage(0); load(booking.dataset.taken) })
  load()
}
