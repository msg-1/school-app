import { ArrowLeft, ChevronRight, ShieldCheck } from 'lucide-react'
import { useState } from 'react'
import { useSearchParams } from 'react-router'
import { addDays, api, type Area, type Level, moment, ROLE_NAMES, today } from '../api'
import { Confirm, Dialog, Form, Problem, Search, Select, type Sort, sorted, Text, useLoad, useSave, useToast, useUnsaved } from '../ui'
import { LevelHelp, LEVELS } from './Settings'

type Given = { areas: Partial<Record<Area, Level>>; starts_at: string; ends_at: string | null; started: boolean } | null
type Person = { id: string; name: string; roles: string[]; byRole: Record<Area, Level>; full: Given; areas: Given }
type Time = { how: 'today' | 'week' | 'always' | 'custom'; from: string; until: string }

const until = (g: NonNullable<Given>) => `${g.started ? '' : `from ${moment(g.starts_at)} `}${g.ends_at ? `until ${moment(g.ends_at)}` : 'until you stop it'}`
/** A saved time as the date box wants it, on India's clock. */
const box = (iso: string) => new Date(iso).toLocaleString('sv-SE', { timeZone: 'Asia/Kolkata' }).slice(0, 16).replace(' ', 'T')
const timeOf = (g: Given, how: Time['how']): Time => (g?.ends_at || (g && !g.started) ? { how: 'custom', from: g.started ? '' : box(g.starts_at), until: g.ends_at ? box(g.ends_at) : '' } : { how: g ? 'always' : how, from: '', until: '' })
const period = (t: Time) => {
  const india = (v: string) => (v ? `${v}:00+05:30` : null)
  if (t.how === 'custom') return { startsAt: india(t.from), endsAt: india(t.until) }
  return { startsAt: null, endsAt: t.how === 'always' ? null : `${addDays(today(), t.how === 'week' ? 6 : 0)}T23:59:00+05:30` }
}

/** Search for one person, then give them the head's access for a time, or change single pages for them alone. */
export function PersonAccess() {
  const { data, error, reload } = useLoad<Person[]>('/permissions/people')
  const [params, setParams] = useSearchParams()
  const [find, setFind] = useState('')
  const [sort, setSort] = useState<Sort>('az')
  const chosen = data?.find((p) => p.id === params.get('who'))
  if (chosen) return <One key={chosen.id + JSON.stringify(chosen.areas)} p={chosen} reload={reload} onBack={() => setParams({})} />
  const rows = sorted(data?.filter((p) => p.name.toLowerCase().includes(find.trim().toLowerCase())), sort, (p) => p.name)
  const special = rows?.filter((p) => p.full || p.areas)
  const row = (p: Person) => (
    <button key={p.id} className="panel-row" onClick={() => setParams({ who: p.id })}><b>{p.name}</b><span>{p.full ? <em className="mark">Full access {until(p.full)}</em> : p.areas ? <em className="mark">Own access {until(p.areas)}</em> : p.roles.map((r) => ROLE_NAMES[r]).join(', ')}</span><ChevronRight /></button>
  )
  return (
    <section className="person">
      <h2>Access for one person</h2>
      <p className="hint">For a vice principal, or a teacher who takes over while the head is away. They keep their own login and password, so nobody shares one. It can end by itself.</p>
      <Problem error={error} />
      <div className="filters"><Search label="Name of the staff member" value={find} onChange={setFind} sorts={['az', 'za']} sort={sort} onSort={setSort} /></div>
      {!!special?.length && <><h3>With access of their own</h3>{special.map(row)}</>}
      {rows && <>{rows.length > special!.length && <h3>{special!.length ? 'Everyone else' : 'All staff'}</h3>}{rows.filter((p) => !p.full && !p.areas).map(row)}{!rows.length && <p className="faint">Nobody matches. Try a shorter name.</p>}</>}
    </section>
  )
}

function When({ v, set, error }: { v: Time; set: (t: Time) => void; error?: string }) {
  return <>
    <Select label="For how long" value={v.how} onChange={(how) => set({ ...v, how: how as Time['how'] })} options={[{ value: 'today', label: 'Today, until midnight' }, { value: 'week', label: '7 days, today included' }, { value: 'always', label: 'Until I stop it' }, { value: 'custom', label: 'Choose days and times' }]} />
    {v.how === 'custom' && <div className="pair"><Text label="From" type="datetime-local" value={v.from} help="Leave it empty to start now." onChange={(from) => set({ ...v, from })} /><Text label="Until" type="datetime-local" value={v.until} error={error} help="Leave it empty to stop it yourself." onChange={(u) => set({ ...v, until: u })} /></div>}
  </>
}

function One({ p, reload, onBack }: { p: Person; reload: () => Promise<void>; onBack: () => void }) {
  const list = useLoad<{ areas: { area: Area; label: string; allowed: Level[] }[] }>('/permissions')
  const [asking, setAsking] = useState<'give' | 'stop'>()
  const [areas, setAreas] = useState(p.areas?.areas ?? {})
  const [time, setTime] = useState(timeOf(p.areas, 'always'))
  const s = useSave()
  const toast = useToast()
  const start = JSON.stringify([p.areas?.areas ?? {}, timeOf(p.areas, 'always')])
  const changed = JSON.stringify([areas, time]) !== start && (Object.keys(areas).length > 0 || !!p.areas)
  useUnsaved(changed)
  const set = (area: Area, level: string) => setAreas(({ [area]: _, ...rest }) => (level ? { ...rest, [area]: level as Level } : rest))
  return (
    <section className="person">
      <p><button className="quiet" onClick={onBack}><ArrowLeft />All staff</button></p>
      <h2>{p.name}</h2>
      <p className="hint">{p.roles.map((r) => ROLE_NAMES[r]).join(', ')}</p>
      <h3><ShieldCheck />Full access, like the head</h3>
      {p.full ? <p className="notice"><b>{p.full.started ? 'Has full access' : 'Gets full access'} {until(p.full)}.</b></p> : <p className="hint">They see and change everything in the school, private student details and fees too. Only four things stay with you: who is the head, your password, their own roles, and who can do what.</p>}
      <p className="actions after"><button className={p.full ? '' : 'main'} onClick={() => setAsking('give')}>{p.full ? 'Change the time' : 'Give full access'}</button>{p.full && <button onClick={() => setAsking('stop')}>Stop full access</button>}</p>
      <h3>Only some pages</h3>
      <p className="hint">Give this person more or less than their role on a page. Others with that role stay as they are. “(role)” marks what the role gives.</p>
      <LevelHelp />
      <Problem error={list.error} />
      {list.data && <Form busy={s.busy} error={s.error} save="Save access" disabled={!changed} onSubmit={() => s.run(async () => { await api('PUT', `/permissions/people/${p.id}/areas`, { areas, ...period(time) }); toast('Access saved'); await reload() })}>
        <table className="roles"><tbody>{list.data.areas.map((a) => (
          <tr key={a.area} className={areas[a.area] ? 'on' : ''}><th scope="row">{a.label}</th>
            <td><select aria-label={a.label} value={areas[a.area] ?? ''} onChange={(e) => set(a.area, e.target.value)}>
              <option value="">{LEVELS[p.byRole[a.area]]} (role)</option>
              {a.allowed.map((l) => <option key={l} value={l}>{LEVELS[l]}</option>)}
            </select></td></tr>
        ))}</tbody></table>
        {Object.keys(areas).length > 0 && <When v={time} set={setTime} error={s.fields.endsAt} />}
      </Form>}
      {asking === 'give' && <Give p={p} onClose={() => setAsking(undefined)} onDone={() => { toast(`Saved. ${p.name} gets an alert.`); setAsking(undefined); void reload() }} />}
      {asking === 'stop' && <Confirm title={`Stop full access for ${p.name}?`} action="Stop full access" onClose={() => setAsking(undefined)} onYes={async () => { await api('DELETE', `/permissions/people/${p.id}/full`); toast('Full access stopped'); setAsking(undefined); await reload() }}>It ends at once. What they did in that time stays, and the audit log shows it under their name.</Confirm>}
    </section>
  )
}

function Give({ p, onClose, onDone }: { p: Person; onClose: () => void; onDone: () => void }) {
  const [time, setTime] = useState(timeOf(p.full, 'today'))
  const s = useSave()
  return (
    <Dialog title={`Full access for ${p.name}`} onClose={onClose}>
      <p>They log in as usual, with their own password. No new password is needed, and it ends by itself at the time you choose.</p>
      <Form busy={s.busy} error={s.error} save="Give full access" onSubmit={() => s.run(async () => { await api('PUT', `/permissions/people/${p.id}/full`, period(time)); onDone() })}>
        <When v={time} set={setTime} error={s.fields.endsAt} />
      </Form>
    </Dialog>
  )
}
