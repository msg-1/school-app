import { Plus, Undo2, X } from 'lucide-react'
import { useState } from 'react'
import { api, day, type Level, moment, ROLE_NAMES, rolesFor } from '../api'
import { Dialog, PageIcon, Problem, Tabs, useCan, useLoad, useMe, useSave, useToast, useUnsaved } from '../ui'
import { FONTS, TEXT_SIZES } from '../theme'

type Option = { value: string | number; label: string }
export type Setting = { key: string; group: string; label: string; help: string; input: { kind: 'choice' | 'many' | 'colour' | 'names' | 'number' | 'bands' | 'look'; options: Option[]; unit?: string }; value: any; scheduled: { value: any; from: string }[] }

export const words = (s: Setting, value: any) => (s.input.kind === 'bands' ? value.map((b: any) => `${b.name} from ${b.from}%`).join(', ') : s.input.kind === 'number' ? (s.input.unit === '₹' ? `₹${value.toLocaleString('en-IN')}` : `${value} ${s.input.unit}`) : s.input.kind === 'names' ? value.map((x: any) => x.label).join(', ') || 'None' : Array.isArray(value) ? s.input.options.filter((o) => value.includes(o.value)).map((o) => o.label).join(', ') || 'None' : (s.input.options.find((o) => o.value === value)?.label ?? String(value)))

/** Shown in School preferences, so the rules leave them out. */
export const PREFERENCES = ['yearStart', 'yearEnd', 'maxDiscount']

export function Rules({ title, list, reload }: { title: string; list: Setting[]; reload: () => Promise<void> }) {
  return (
    <section><h2>{title}</h2>
      <p className="hint">Each rule already has a usual value, so change only what is different for you. Every change is recorded and can be undone.</p>
      {list.map((s) => <One key={s.key + JSON.stringify([s.value, s.scheduled])} s={s} reload={reload} />)}
    </section>
  )
}

/** Shows what a choice looks like, before anyone saves it. */
function Sample({ of, value }: { of: string; value: string }) {
  if (of === 'icons') return <span className="sample">{['/students', '/attendance', '/fees', '/diary'].map((p) => <PageIcon key={p} path={p} look={value} />)}</span>
  if (of === 'menu') return <span className={`sample menu ${value}`}>{['/students', '/attendance'].map((p) => <PageIcon key={p} path={p} />)}</span>
  if (of === 'textSize') return <span className="sample" style={{ fontSize: `${TEXT_SIZES[value]! * 1.1}rem` }}>Class 5 A, ₹1,250</span>
  return <span className="sample" style={{ fontFamily: FONTS[value]?.family }}>Class 5 A, ₹1,250</span>
}

function One({ s, reload }: { s: Setting; reload: () => Promise<void> }) {
  const [value, setValue] = useState(s.value)
  const [from, setFrom] = useState('')
  const [history, setHistory] = useState(false)
  const save = useSave()
  const toast = useToast()
  const can = useCan('settings')
  const { reload: reloadMe } = useMe()
  const changed = JSON.stringify(value) !== JSON.stringify(s.value)
  useUnsaved(changed)
  const { kind, options } = s.input
  return (
    <div className="setting">
      <div><h3 id={`s-${s.key}`}>{s.label}</h3><p>{s.help}</p></div>
      <div>
        {kind === 'choice' && <select aria-labelledby={`s-${s.key}`} disabled={!can} value={value} onChange={(e) => setValue(options.find((o) => String(o.value) === e.target.value)!.value)}>{options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}</select>}
        {kind === 'many' && <fieldset className="checks" aria-labelledby={`s-${s.key}`} disabled={!can}>{options.map((o) => <label key={o.value}><input type="checkbox" checked={value.includes(o.value)} onChange={(e) => setValue(options.map((x) => x.value).filter((x) => (x === o.value ? e.target.checked : value.includes(x))))} />{o.label}</label>)}</fieldset>}
        {kind === 'colour' && <fieldset className="colours" aria-labelledby={`s-${s.key}`} disabled={!can}>{options.map((o) => <label key={o.value}><input type="radio" name={s.key} checked={value === o.value} onChange={() => setValue(o.value)} /><i style={{ background: String(o.value) }} />{o.label}</label>)}</fieldset>}
        {kind === 'look' && <fieldset className="looks" aria-labelledby={`s-${s.key}`} disabled={!can}>{options.map((o) => <label key={o.value}><input type="radio" name={s.key} checked={value === o.value} onChange={() => setValue(o.value)} /><Sample of={s.key} value={String(o.value)} /><span>{o.label}</span></label>)}</fieldset>}
        {kind === 'number' && <span className="unit">{s.input.unit === '₹' && '₹'}<input type="number" min={0} step={1} aria-labelledby={`s-${s.key}`} disabled={!can} value={value ?? ''} onChange={(e) => setValue(e.target.value === '' ? null : Number(e.target.value))} />{s.input.unit !== '₹' && s.input.unit}</span>}
        {kind === 'bands' && (
          <fieldset className="names" aria-labelledby={`s-${s.key}`} disabled={!can}>
            {value.map((b: { name: string; from: number }, i: number) => (
              <span key={i} className="unit"><input className="short" aria-label={`Grade ${i + 1}`} maxLength={12} value={b.name} onChange={(e) => setValue(value.map((x: any, j: number) => (j === i ? { ...x, name: e.target.value } : x)))} />from
                <input className="short" type="number" min={0} max={100} aria-label={`${b.name || `Grade ${i + 1}`} starts at, percent`} disabled={i === value.length - 1} value={b.from ?? ''} onChange={(e) => setValue(value.map((x: any, j: number) => (j === i ? { ...x, from: e.target.value === '' ? null : Number(e.target.value) } : x)))} />%
                {value.length > 1 && i < value.length - 1 && <button className="icon" aria-label={`Remove grade ${b.name}`} onClick={() => setValue(value.filter((_: any, j: number) => j !== i))}><X /></button>}</span>
            ))}
            <button className="add" onClick={() => setValue([{ name: '', from: null }, ...value])}><Plus />Add grade at the top</button>
            <small>Highest first. Each must start lower than the one above, and the last starts at 0.</small>
          </fieldset>
        )}
        {kind === 'names' && (
          <fieldset className="names" aria-labelledby={`s-${s.key}`} disabled={!can}>
            {value.map((x: { id: string; label: string }, i: number) => (
              <span key={x.id}><input aria-label={`Field ${i + 1}`} maxLength={60} value={x.label} onChange={(e) => setValue(value.map((y: any) => (y.id === x.id ? { ...y, label: e.target.value } : y)))} />
                <button className="icon" aria-label={`Remove ${x.label || `field ${i + 1}`}`} onClick={() => setValue(value.filter((y: any) => y.id !== x.id))}><X /></button></span>
            ))}
            <button className="add" onClick={() => setValue([...value, { id: `own_${crypto.getRandomValues(new Uint32Array(2)).reduce((t, n) => t + n.toString(36), '').slice(0, 10).padEnd(6, '0')}`, label: '' }])}><Plus />Add field</button>
          </fieldset>
        )}
        {s.scheduled.map((x) => <p key={x.from} className="hint">From {day(x.from)}: {words(s, x.value)}</p>)}
        <Problem error={save.error} />
        {changed && (
          <div className="apply">
            <label>Apply from <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} /></label><span className="hint">Leave empty for today.</span>
            <button onClick={() => { setValue(s.value); setFrom('') }}>Cancel</button>
            <button className="main" disabled={save.busy} onClick={() => save.run(async () => { await api('PUT', `/settings/${s.key}`, { value, from: from || null }); toast('Setting saved'); await reload(); await reloadMe() })}>Save setting</button>
          </div>
        )}
        <button className="quiet" onClick={() => setHistory(true)}>See past changes</button>
      </div>
      {history && <History s={s} can={can} onClose={() => setHistory(false)} onUndone={async () => { setHistory(false); await reload(); await reloadMe() }} />}
    </div>
  )
}

export function History({ s, can, onClose, onUndone }: { s: Setting; can: boolean; onClose: () => void; onUndone: () => Promise<void> }) {
  const { data, error } = useLoad<any[]>(`/settings/${s.key}/history`)
  const save = useSave()
  const toast = useToast()
  return (
    <Dialog title={s.label} onClose={onClose}>
      <Problem error={error ?? save.error} />
      {data && !data.length && <p>This has not been changed since the school was added.</p>}
      <ul className="history">{data?.map((h) => <li key={h.id}><b>{words(s, h.value)}</b><small>{h.who}, {moment(h.created_at)}. Applies from {day(h.effective_from)}.</small></li>)}</ul>
      {can && !!data?.length && <footer><button disabled={save.busy} onClick={() => save.run(async () => { await api('POST', `/settings/${s.key}/undo`); toast('Last change undone'); await onUndone() })}><Undo2 />Undo the last change</button></footer>}
    </Dialog>
  )
}

export const LEVELS: Record<Level, string> = { none: 'No access', own: 'Own only', view: 'Can see', edit: 'Can change' }

/** What the four levels mean, for whoever chooses between them. */
export const LevelHelp = () => (
  <ul className="explain">
    <li><b>No access:</b> the page is not in their menu.</li>
    <li><b>Own only:</b> just their own sections, subjects or bus, not the whole school.</li>
    <li><b>Can see:</b> everything in the school, but they change nothing.</li>
    <li><b>Can change:</b> they see, add and edit everything.</li>
  </ul>
)

export function Permissions() {
  const { data, error, reload } = useLoad<{ areas: { area: string; label: string; allowed: Level[]; access: Record<string, Level> }[] }>('/permissions')
  const [role, setRole] = useState('teacher')
  const { me } = useMe()
  const save = useSave()
  const toast = useToast()
  return (
    <section>
      <h2>Who can do what</h2>
      <p className="hint">Choose a role to see what it can open. Each choice saves straight away and applies at once. The head always has full access. Someone with several roles gets the widest access.</p>
      <LevelHelp />
      <Problem error={error ?? save.error} />
      {data && <>
        <Tabs label="Role" value={role} onChange={setRole} options={rolesFor(me).filter(([r]) => r !== 'admin').map(([value, label]) => ({ value, label }))} />
        <table className="roles">
          <tbody>{data.areas.map((a) => (
            <tr key={a.area}><th scope="row">{a.label}</th>
              <td><select aria-label={`${ROLE_NAMES[role]}: ${a.label}`} className={a.access[role] === 'none' ? 'faint' : ''} value={a.access[role]} disabled={save.busy} onChange={(e) => save.run(async () => { await api('PUT', '/permissions', { role, area: a.area, access: e.target.value }); toast('Access changed'); await reload() })}>
                {a.allowed.map((l) => <option key={l} value={l}>{LEVELS[l]}</option>)}
              </select></td>
            </tr>
          ))}</tbody>
        </table>
      </>}
    </section>
  )
}
