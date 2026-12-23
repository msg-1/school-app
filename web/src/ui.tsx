import { ArrowDownAZ, ArrowDownZA, ArrowUpDown, ChevronDown, CirclePlus, Pencil, Trash2, X } from 'lucide-react'
import { createContext, type CSSProperties, type FormEvent, Fragment, type ReactNode, useCallback, useContext, useEffect, useId, useRef, useState } from 'react'
import { Link, useLocation } from 'react-router'
import { api, ApiError, type Me } from './api'
import { hasIcon, iconOf } from './theme'

export type MenuGroup = { label: string; items: { to: string; label: string; does: string }[] }
/** The side menu of the person logged in. The dashboard and the guide are made from it. */
export const MenuContext = createContext<MenuGroup[]>([])
export const MeContext = createContext<{ me: Me; reload: () => Promise<void> }>(null!)
export const useMe = () => useContext(MeContext)
export const useCan = (area: keyof Me['access']) => useMe().me.access[area] === 'edit'

/** The icon of a page in its own colour. `look` is the school's choice, unless one is given to show what it looks like. */
export function PageIcon({ path, look }: { path: string; look?: string }) {
  const me = useMe()?.me
  const { icon: Icon, strong, pale } = iconOf(path)
  return <span className={`page-icon ${look ?? me?.school?.icons ?? 'soft'}`} style={{ '--strong': strong, '--pale': pale } as CSSProperties} aria-hidden><Icon /></span>
}

const ToastContext = createContext<(message: string) => void>(() => {})
export const useToast = () => useContext(ToastContext)
export function ToastArea({ children }: { children: ReactNode }) {
  const [message, setMessage] = useState('')
  useEffect(() => {
    if (!message) return
    const t = setTimeout(() => setMessage(''), 4000)
    return () => clearTimeout(t)
  }, [message])
  return (
    <ToastContext value={setMessage}>
      {children}
      <div className="toast" role="status">{message && <p>{message}</p>}</div>
    </ToastContext>
  )
}

/** Loads a page's data. `reload` keeps the old rows on screen until the new ones arrive. */
export function useLoad<T = any>(path: string | null) {
  const [data, setData] = useState<T>()
  const [error, setError] = useState<ApiError>()
  const latest = useRef(path)
  latest.current = path
  const reload = useCallback(async () => {
    if (!path) return
    try {
      const d = await api<T>('GET', path)
      if (latest.current !== path) return
      setData(d)
      setError(undefined)
    } catch (e) {
      if (latest.current === path) setError(e as ApiError)
    }
  }, [path])
  useEffect(() => {
    setData(undefined)
    void reload()
  }, [reload])
  return { data, error, reload }
}

/** Keeps a page fresh every 10 seconds while someone is looking at it. */
export function useEvery(reload: () => Promise<void>) {
  useEffect(() => {
    const t = setInterval(() => { if (document.visibilityState === 'visible') void reload() }, 10_000)
    return () => clearInterval(t)
  }, [reload])
}

export function Problem({ error }: { error?: ApiError | null }) {
  if (!error) return null
  return (
    <p className="problem" role="alert">
      {error.message}
      {error.status >= 500 && error.requestId && <small> Number {error.requestId}.</small>}
    </p>
  )
}

/** True for a page shown beside a list. Its heading then sits in the pane, not in the bar on top. */
export const Beside = createContext(false)

export function Page({ title, note, action, children }: { title: string; note?: ReactNode; action?: ReactNode; children: ReactNode }) {
  const beside = useContext(Beside)
  const path = useLocation().pathname.match(/^\/(my\/)?[^/]*/)![0]
  useEffect(() => { document.title = title }, [title])
  if (beside) return <><header className="who"><div><h2>{title}</h2>{note && <p>{note}</p>}</div>{action}</header>{children}</>
  return (
    <>
      <header className="page-head">
        <div className="page-title">{hasIcon(path) && <PageIcon path={path} />}<div><h1>{title}</h1>{note && <p>{note}</p>}</div></div>
        {action}
      </header>
      {children}
    </>
  )
}

const SORTS = { class: 'By class', az: 'Name, A to Z', za: 'Name, Z to A', number: 'Admission number', active: 'Active first', new: 'Newest first', old: 'Oldest first', high: 'Highest amount first' }
export type Sort = keyof typeof SORTS
/** A search box, with the button that puts the list in order beside it. */
export function Search<S extends Sort>({ label, value, onChange, sorts, sort, onSort, autoFocus }: { label: string; value: string; onChange: (v: string) => void; sorts: readonly S[]; sort: S; onSort: (s: S) => void; autoFocus?: boolean }) {
  const Icon = sort === 'az' ? ArrowDownAZ : sort === 'za' ? ArrowDownZA : ArrowUpDown
  return (
    <div className="search">
      <input type="search" aria-label={label} placeholder={label} value={value} onChange={(e) => onChange(e.target.value)} autoFocus={autoFocus} />
      <span className="sort" title={`Sort: ${SORTS[sort]}`}><Icon aria-hidden /><select aria-label="Sort" value={sort} onChange={(e) => onSort(e.target.value as S)}>{sorts.map((s) => <option key={s} value={s}>{SORTS[s]}</option>)}</select></span>
    </div>
  )
}
/** Puts rows in order by name, with Class 2 before Class 10. Any other order is the one they came in. */
export function sorted<T>(rows: T[] | undefined, sort: Sort, name: (row: T) => string) {
  if (sort !== 'az' && sort !== 'za') return rows
  const list = rows && [...rows].sort((a, b) => name(a).localeCompare(name(b), 'en', { numeric: true }))
  return sort === 'za' ? list?.reverse() : list
}

/** The layout of every page with records: the list on the left, the chosen one on the right. A phone shows one at a time. */
export function Split<T extends { id: string }>({ id, base, query = '', all, add, form, filters, above, rows, error, empty, item, more, reload, children }: {
  id?: string; base: string; query?: string; all: string; /** The first row, which opens an empty form. */ add?: string | false; /** Adds and changes records above the list. */ form?: ReactNode; filters?: ReactNode; above?: ReactNode; rows?: T[]; error?: ApiError; empty: ReactNode; more?: ReactNode; reload?: () => unknown; children: ReactNode
  item: (row: T) => { title: string; icon?: ReactNode; /** Rows with the same one stand together under it. */ group?: string | false; note?: ReactNode; mark?: ReactNode; /** Buttons beside the row. */ tools?: ReactNode }
}) {
  const latest = useRef(reload)
  latest.current = reload
  useEffect(() => {
    const again = () => void latest.current?.()
    window.addEventListener('saved', again)
    return () => window.removeEventListener('saved', again)
  }, [])
  return (
    <div className={`diary${id ? ' chosen' : ''}${form ? ' wide' : ''}`}>
      <div className="people">
        {form}
        {filters && <div className="filters">{filters}</div>}
        {above}
        {add && <Link className={id === 'new' ? 'add-row on' : 'add-row'} to={`${base}/new`}><CirclePlus /><b>{add}</b></Link>}
        <Problem error={error} />
        {!rows && !error && <p className="wait">Loading…</p>}
        {rows && !rows.length && <p className="faint">{empty}</p>}
        {rows?.map((r, i) => {
          const x = item(r)
          const heading = x.group && (!i || item(rows[i - 1]!).group !== x.group) && <h2 className="group-row">{x.group}</h2>
          const link = <Link to={`${base}/${r.id}${query}`} className={r.id === id ? 'on' : ''} aria-current={r.id === id ? 'page' : undefined}>{x.icon}<b>{x.title}</b>{x.mark && <em className="mark">{x.mark}</em>}{x.note && <small>{x.note}</small>}</Link>
          return <Fragment key={r.id}>{heading}{x.tools ? <div className="row">{link}<span>{x.tools}</span></div> : link}</Fragment>
        })}
        {more}
      </div>
      {/* Nothing opens by itself, so nobody's details show before they are asked for. */}
      {!id && <p className="faint">Choose one from the list to see its details here.</p>}
      {id && <div className="pane" key={id}><Link className="back" to={`${base}${query}`}>{all}</Link><Beside value>{children}</Beside></div>}
    </div>
  )
}

/** Shows a list like a school register: numbered in the margin, one ruled line each. */
export function Register<T extends { id: string }>({ rows, heads, error, empty, children, onOpen, after = 0 }: {
  /** Names of the columns, shown where there is room for columns. */
  heads?: string[]
  rows?: T[]; error?: ApiError; empty: ReactNode; children: (row: T) => ReactNode; onOpen?: (row: T) => void; after?: number
}) {
  if (error) return <Problem error={error} />
  if (!rows) return <p className="wait">Loading…</p>
  if (!rows.length) return <div className="empty">{empty}</div>
  return <>
    {heads && <div className={onOpen ? 'heads opens' : 'heads'} aria-hidden>{heads.map((h) => <span key={h}>{h}</span>)}</div>}
    <ol className="register">
      {rows.map((r, i) => (
        <li key={r.id}>
          <span className="serial" aria-hidden>{after + i + 1}</span>
          {onOpen ? <button className="line" onClick={() => onOpen(r)}>{children(r)}</button> : <div className="line">{children(r)}</div>}
        </li>
      ))}
    </ol>
  </>
}

export function Field({ label, error, help, children }: { label: string; error?: string; help?: string; children: (p: { id: string; 'aria-invalid': boolean; 'aria-describedby'?: string }) => ReactNode }) {
  const id = useId()
  const about = error || help ? `${id}-about` : undefined
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      {children({ id, 'aria-invalid': !!error, 'aria-describedby': about })}
      {about && <small id={about} className={error ? 'bad' : ''}>{error ?? help}</small>}
    </div>
  )
}

export function Text({ label, value, onChange, error, help, ...rest }: {
  label: string; value: string; onChange: (v: string) => void; error?: string; help?: string
} & Omit<React.ComponentProps<'input'>, 'onChange' | 'value'>) {
  return <Field label={label} error={error} help={help}>{(p) => <input {...rest} {...p} value={value} onChange={(e) => onChange(e.target.value)} />}</Field>
}

export function Select({ label, value, onChange, options, error, help, blank, disabled }: {
  label: string; value: string; onChange: (v: string) => void; options: { value: string; label: string }[]; error?: string; help?: string; blank?: string; disabled?: boolean
}) {
  return (
    <Field label={label} error={error} help={help}>
      {(p) => (
        <select {...p} disabled={disabled} value={value} onChange={(e) => onChange(e.target.value)}>
          {blank !== undefined && <option value="">{blank}</option>}
          {options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
        </select>
      )}
    </Field>
  )
}

/** Runs a save once at a time, and holds the error for the form to show. */
export function useSave() {
  const [error, setError] = useState<ApiError | null>(null)
  const [busy, setBusy] = useState(false)
  const running = useRef(false)
  const run = async (work: () => Promise<unknown>) => {
    if (running.current) return false
    running.current = true
    setBusy(true)
    setError(null)
    try {
      await work()
      return true
    } catch (e) {
      if (!(e instanceof ApiError)) throw e
      setError(e)
      return false
    } finally {
      running.current = false
      setBusy(false)
    }
  }
  return { error, busy, run, fields: error?.fields ?? {} }
}

/** How a form is closed without saving. Set by whatever holds the form. */
export const Closing = createContext<(() => void) | null>(null)

/** With `unsaved`, closing it asks first. */
export function Dialog({ title, onClose, wide, unsaved, children }: { wide?: boolean; unsaved?: boolean; title: string; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null)
  const id = useId()
  const leave = () => !unsaved || confirm('Your changes are not saved. Close this?')
  useEffect(() => { if (!ref.current!.open) ref.current!.showModal() }, [])
  return (
    <dialog ref={ref} className={wide ? 'wide' : undefined} aria-labelledby={id} onClose={onClose} onCancel={(e) => { if (e.target === ref.current && !leave()) e.preventDefault() }}>
      <header><h2 id={id}>{title}</h2><button className="icon" aria-label="Close" onClick={() => leave() && ref.current!.close()}><X /></button></header>
      <Closing value={onClose}>{children}</Closing>
    </dialog>
  )
}

/** A form beside what it changes, or above it on a small screen. Used where a pop-up would hide the rest. */
export function Side({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLElement>(null)
  const id = useId()
  // Boxes with autoFocus have already taken the focus by now.
  useEffect(() => { if (!ref.current!.contains(document.activeElement)) ref.current!.focus() }, [])
  return (
    <section ref={ref} className="side" tabIndex={-1} aria-labelledby={id} onKeyDown={(e) => { if (e.key === 'Escape') onClose() }}>
      <header><h2 id={id}>{title}</h2><button className="icon" aria-label="Close" onClick={onClose}><X /></button></header>
      <Closing value={onClose}>{children}</Closing>
    </section>
  )
}
/** The same form when it is all that the pane shows. */
export const Alone = ({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) => <Page title={title}><Closing value={onClose}>{children}</Closing></Page>

/** A form that stays on the page, above or in the place of what it changes. */
export const Entry = ({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) => <section className="entry"><h2>{title}</h2><Closing value={onClose}>{children}</Closing></section>
/** Edit and delete, at the end of a row. */
export const Tools = ({ name, onEdit, onDelete }: { name: string; onEdit: () => void; onDelete: () => void }) => <>
  <button className="icon" title="Edit" aria-label={`Edit ${name}`} onClick={onEdit}><Pencil /></button>
  <button className="icon" title="Delete" aria-label={`Delete ${name}`} onClick={onDelete}><Trash2 /></button>
</>

/** Asks before a link or a closed tab throws the changes away. */
/** Several boxes can be waiting at once, but one click asks only once. */
const asked = new WeakSet<Event>()
export function useUnsaved(on: boolean) {
  useEffect(() => {
    if (!on) return
    const click = (e: MouseEvent) => {
      const a = (e.target as Element).closest('a[href]')
      if (!a || a.hasAttribute('target') || asked.has(e)) return
      asked.add(e)
      if (!confirm('Your changes are not saved. Leave this page?')) { e.preventDefault(); e.stopPropagation() }
    }
    const close = (e: BeforeUnloadEvent) => e.preventDefault()
    document.addEventListener('click', click, true)
    window.addEventListener('beforeunload', close)
    return () => { document.removeEventListener('click', click, true); window.removeEventListener('beforeunload', close) }
  }, [on])
}

/** Shows how much is waiting to be saved. Nothing is kept until Save. */
export function SaveBar({ changes, busy, onSave, onCancel }: { changes: number; busy: boolean; onSave: () => void; onCancel: () => void }) {
  useUnsaved(changes > 0)
  return <footer className="save-bar"><span>{changes ? `${changes} ${changes === 1 ? 'change' : 'changes'} not saved yet` : 'Nothing changed'}</span><button disabled={busy} onClick={onCancel}>Cancel</button><button className="main" disabled={busy || !changes} onClick={onSave}>{busy ? 'Saving…' : 'Save'}</button></footer>
}

export function Form({ onSubmit, busy, error, save, children, extra, cancel = 'Cancel', disabled }: {
  onSubmit: () => void; busy: boolean; error: ApiError | null; save: string; children: ReactNode; extra?: ReactNode; cancel?: string; disabled?: boolean
}) {
  const close = useContext(Closing)
  const ref = useRef<HTMLFormElement>(null)
  const [half, setHalf] = useState(false)
  // On a long form the marked field may be out of sight.
  useEffect(() => { if (error) ref.current?.querySelector<HTMLElement>('[aria-invalid=true]')?.focus() }, [error])
  return (
    <form ref={ref} noValidate onSubmit={(e: FormEvent) => {
      e.preventDefault()
      // A date typed only half looks empty to the page, and empty can mean "no end".
      const bad = [...ref.current!.querySelectorAll('input')].find((i) => i.validity.badInput)
      setHalf(!!bad)
      if (bad) bad.focus()
      else onSubmit()
    }}>
      {children}
      {half && <p className="problem" role="alert">A date or time is typed only half. Complete it or clear it.</p>}
      {error && !Object.keys(error.fields).length && <Problem error={error} />}
      <footer>{extra}{close && <button type="button" onClick={close}>{cancel}</button>}<button className="main" disabled={busy || disabled}>{busy ? 'Saving…' : save}</button></footer>
    </form>
  )
}

export function Confirm({ title, children, action, danger = true, onYes, onClose }: {
  title: string; children: ReactNode; action: string; danger?: boolean; onYes: () => Promise<unknown>; onClose: () => void
}) {
  const s = useSave()
  return (
    <Dialog title={title} onClose={onClose}>
      <div>{children}</div>
      <Problem error={s.error} />
      <footer>
        <button onClick={onClose}>{danger ? 'Keep' : 'Cancel'}</button>
        <button className={danger ? 'main danger' : 'main'} disabled={s.busy} onClick={() => s.run(onYes)}>{action}</button>
      </footer>
    </Dialog>
  )
}

/** For what cannot be undone: the button works only after the name is typed. */
export function DeleteForGood({ name, what, children, onYes, onClose }: { name: string; what: string; children: ReactNode; onYes: () => Promise<unknown>; onClose: () => void }) {
  const s = useSave()
  const [typed, setTyped] = useState('')
  return (
    <Dialog title={`Delete ${name} for good?`} onClose={onClose}>
      <div>{children}</div>
      <Text label={`To confirm, type ${name}`} value={typed} onChange={setTyped} />
      <Problem error={s.error} />
      <footer>
        <button onClick={onClose}>Keep</button>
        <button className="main danger" disabled={s.busy || typed.trim().replace(/\s+/g, ' ') !== name.replace(/\s+/g, ' ').trim()} onClick={() => s.run(onYes)}>Delete {what}</button>
      </footer>
    </Dialog>
  )
}

/** When a login is also used at another school: asks the platform owner to allow the reset. `path` is the student or the staff member. */
export function AskOwner({ path, onClose }: { path: string; onClose: () => void }) {
  const toast = useToast()
  return (
    <Confirm title="Ask the platform owner?" action="Send request" danger={false} onClose={onClose} onYes={async () => { await api('POST', `${path}/ask-reset`); toast('Request sent. You get an alert with the answer.'); onClose() }}>
      This login is also used at another school, so no school can reset it alone. The platform owner gets your request. When it is allowed, come back here and reset the password.
    </Confirm>
  )
}

export function TemporaryPassword({ name, login, password, onClose }: { name: string; login: string; password: string | null; onClose: () => void }) {
  const toast = useToast()
  return (
    <Dialog title={password ? 'Give this password to them' : 'They can log in now'} onClose={onClose}>
      {password ? (
        <>
          <p>{name} logs in with <b>{login}</b> and this temporary password, then chooses their own. The app does not send it. Tell them, or copy it into a message. It is shown only once and works for 30 days.</p>
          <p className="password">{password}</p>
        </>
      ) : <p>{name} already has a login from another school. They use <b>{login}</b> and their usual password.</p>}
      <footer>
        {password && <button onClick={() => navigator.clipboard.writeText(`${location.origin}\nLogin: ${login}\nTemporary password: ${password}\nTo put it on a phone: ${location.origin}/site/install.html`).then(() => toast('Copied. Paste it into a message to them.'), () => toast('Could not copy. Write it down instead.'))}>Copy login details</button>}
        <button className="main" onClick={onClose}>Done</button>
      </footer>
    </Dialog>
  )
}

export type NewLogin = { name: string; login: string; password: string }
/** Several new logins at once. They are shown only this time. */
export function NewLogins({ list }: { list: NewLogin[] }) {
  const toast = useToast()
  const copy = () => navigator.clipboard.writeText(['Name\tLogin\tPassword', ...list.map((p) => [p.name, p.login, p.password].join('\t'))].join('\n')).then(() => toast('List copied'), () => toast('Could not copy. Select the table instead.'))
  return (
    <>
      <p>Give each person their login and temporary password. This list is shown only once, so copy it before you leave.</p>
      <div className="scroll"><table className="logins"><thead><tr><th>Name</th><th>Login</th><th>Password</th></tr></thead>
        <tbody>{list.map((p) => <tr key={p.login}><th scope="row">{p.name}</th><td>{p.login}</td><td><b>{p.password}</b></td></tr>)}</tbody></table></div>
      <p className="after"><button className="main" onClick={copy}>Copy list</button></p>
    </>
  )
}

/** Two or more ways to look at the same page. */
export function Tabs<T extends string | number>({ label, value, options, onChange }: { label: string; value: T; options: { value: T; label: string }[]; onChange: (v: T) => void }) {
  return (
    <div className="tabs" role="group" aria-label={label}>
      {options.map((o) => <button key={o.value} aria-pressed={o.value === value} onClick={() => onChange(o.value)}>{o.label}</button>)}
    </div>
  )
}

/** A part of a page that opens and closes. What is inside loads the first time it opens. */
export function Panel({ title, note, start = false, children }: { title: string; note?: ReactNode; start?: boolean; children: ReactNode }) {
  const [seen, setSeen] = useState(start)
  return (
    <details className="panel" open={start} onToggle={(e) => { if (e.currentTarget.open) setSeen(true) }}>
      <summary><h3>{title}</h3>{note && <span>{note}</span>}<ChevronDown aria-hidden /></summary>
      {seen && <div>{children}</div>}
    </details>
  )
}

/** Pairs of a label and what is saved. */
export const Facts = ({ rows }: { rows: [string, ReactNode][] }) => (
  <dl className="facts">{rows.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v || <span className="faint">Not filled in</span>}</dd></div>)}</dl>
)
