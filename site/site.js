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

const views = all('[data-view]')
const show = (v) => { document.body.dataset.pictures = v; for (const b of views) b.setAttribute('aria-pressed', b.dataset.view === v) }
if (views.length) show(store.get('pictures') ?? 'auto')
for (const b of views) b.addEventListener('click', () => { show(b.dataset.view); store.set('pictures', b.dataset.view) })
document.querySelector('.print')?.addEventListener('click', () => { for (const i of all('img')) i.loading = 'eager'; Promise.all(all('img').map((i) => i.decode().catch(() => {}))).then(() => print()) })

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
