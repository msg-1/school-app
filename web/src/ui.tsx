import { ChevronDown, X } from 'lucide-react'
import { type ComponentType, createContext, type FormEvent, type ReactNode, useCallback, useContext, useEffect, useId, useRef, useState } from 'react'
import { useNavigate } from 'react-router'
import { api, ApiError, type Me } from './api'

export type MenuGroup = { label: string; items: { to: string; label: string; icon: ComponentType; does: string }[] }
/** The side menu of the person logged in. The dashboard and the guide are made from it. */
export const MenuContext = createContext<MenuGroup[]>([])
export const MeContext = createContext<{ me: Me; reload: () => Promise<void> }>(null!)
export const useMe = () => useContext(MeContext)
export const useCan = (area: keyof Me['access']) => useMe().me.access[area] === 'edit'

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

/** Beside a list there is room for one record, so a computer opens the first. A phone shows only the list. */
export function useFirst(to: string | undefined | false) {
  const go = useNavigate()
  useEffect(() => { if (to && matchMedia('(min-width: 52.01rem)').matches) go(to, { replace: true }) }, [to, go])
}

export function Problem({ error }: { error?: ApiError | null }) {
  if (!error) return null
  return (
    <p className="problem" role="alert">
      {error.message}
      {error.status >= 500 && error.requestId && <small> Quote number {error.requestId} when you report this.</small>}
    </p>
  )
}

export function Page({ title, note, action, children }: { title: string; note?: ReactNode; action?: ReactNode; children: ReactNode }) {
  useEffect(() => { document.title = title }, [title])
  return (
    <>
      <header className="page-head">
        <div><h1>{title}</h1>{note && <p>{note}</p>}</div>
        {action}
      </header>
      {children}
    </>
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

export function Select({ label, value, onChange, options, error, help, blank }: {
  label: string; value: string; onChange: (v: string) => void; options: { value: string; label: string }[]; error?: string; help?: string; blank?: string
}) {
  return (
    <Field label={label} error={error} help={help}>
      {(p) => (
        <select {...p} value={value} onChange={(e) => onChange(e.target.value)}>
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

export function Dialog({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null)
  const id = useId()
  useEffect(() => { if (!ref.current!.open) ref.current!.showModal() }, [])
  return (
    <dialog ref={ref} aria-labelledby={id} onClose={onClose}>
      <header><h2 id={id}>{title}</h2><button className="icon" aria-label="Close" onClick={() => ref.current!.close()}><X /></button></header>
      {children}
    </dialog>
  )
}

export function Form({ onSubmit, busy, error, save, children, extra, disabled }: {
  onSubmit: () => void; busy: boolean; error: ApiError | null; save: string; children: ReactNode; extra?: ReactNode; disabled?: boolean
}) {
  const ref = useRef<HTMLFormElement>(null)
  // On a long form the marked field may be out of sight.
  useEffect(() => { if (error) ref.current?.querySelector<HTMLElement>('[aria-invalid=true]')?.focus() }, [error])
  return (
    <form ref={ref} noValidate onSubmit={(e: FormEvent) => { e.preventDefault(); onSubmit() }}>
      {children}
      {error && !Object.keys(error.fields).length && <Problem error={error} />}
      <footer>{extra}<button className="main" disabled={busy || disabled}>{busy ? 'Saving…' : save}</button></footer>
    </form>
  )
}

export function Confirm({ title, children, action, danger = true, onYes, onClose }: {
  title: string; children: ReactNode; action: string; danger?: boolean; onYes: () => Promise<unknown>; onClose: () => void
}) {
  const s = useSave()
  return (
    <Dialog title={title} onClose={onClose}>
      <p>{children}</p>
      <Problem error={s.error} />
      <footer>
        <button onClick={onClose}>Keep</button>
        <button className={danger ? 'main danger' : 'main'} disabled={s.busy} onClick={() => s.run(onYes)}>{action}</button>
      </footer>
    </Dialog>
  )
}

export function TemporaryPassword({ name, login, password, onClose }: { name: string; login: string; password: string | null; onClose: () => void }) {
  const toast = useToast()
  return (
    <Dialog title={password ? 'Give this password to them' : 'They can log in now'} onClose={onClose}>
      {password ? (
        <>
          <p>{name} logs in with <b>{login}</b> and this temporary password, then chooses their own. It is shown only once.</p>
          <p className="password">{password}</p>
        </>
      ) : <p>{name} already has a login from another school. They use <b>{login}</b> and their usual password.</p>}
      <footer>
        {password && <button onClick={() => navigator.clipboard.writeText(password).then(() => toast('Password copied'), () => toast('Could not copy. Write it down instead.'))}>Copy password</button>}
        <button className="main" onClick={onClose}>Done</button>
      </footer>
    </Dialog>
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
