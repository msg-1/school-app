import { Plus, X } from 'lucide-react'
import { useState } from 'react'
import { api, today, WEEKDAYS } from '../api'
import { Dialog, Page, Problem, Tabs, useCan, useLoad, useMe, useSave, useToast } from '../ui'

type Period = { id: string; name: string; starts_at: string; ends_at: string; is_break: boolean }
type Slot = { batch_id: string; weekday: number; period_id: string; subject_id: string; subject: string; teacher_id: string | null; teacher: string | null; section: string }

const Head = ({ periods }: { periods: Period[] }) => periods.map((p) => <th key={p.id} scope="col" className={p.is_break ? 'off' : ''}>{p.name}<small>{p.starts_at} to {p.ends_at}</small></th>)

/** One week for one section or one teacher. */
export function Week({ weekdays, periods, slots, show }: { weekdays: number[]; periods: Period[]; slots: Slot[]; show: 'teacher' | 'section' }) {
  const now = new Date(today()).getUTCDay()
  return (
    <div className="scroll sheet week" tabIndex={0} role="region" aria-label="Week">
      <table>
        <thead><tr><th scope="col">Day</th><Head periods={periods} /></tr></thead>
        <tbody>{weekdays.map((d) => (
          <tr key={d} className={d === now ? 'now' : ''}><th scope="row">{WEEKDAYS[d]}</th>
            {periods.map((p) => <td key={p.id} className={p.is_break ? 'off' : ''}>{slots.filter((s) => s.weekday === d && s.period_id === p.id).map((s) => <span key={s.batch_id} className="slot">{s.subject}<small>{show === 'teacher' ? s.teacher : s.section}</small></span>)}</td>)}
          </tr>
        ))}</tbody>
      </table>
    </div>
  )
}

export function Timetable() {
  const { data: t, error, reload } = useLoad<{ weekdays: number[]; periods: Period[]; slots: Slot[]; mine: string; batches: any[]; clashes: any[] }>('/timetable')
  const can = useCan('timetable')
  const { me } = useMe()
  const own = me.access.timetable === 'own'
  const [view, setView] = useState<'day' | 'section' | 'mine'>(own ? 'mine' : 'day')
  const [picked, setPicked] = useState<number>()
  const [batch, setBatch] = useState('')
  const [editing, setEditing] = useState(false)
  const [periods, setPeriods] = useState(false)
  if (!t) return <Page title="Timetable"><Problem error={error} />{!error && <p className="wait">Loading…</p>}</Page>
  const now = new Date(today()).getUTCDay()
  const weekday = picked ?? (t.weekdays.includes(now) ? now : t.weekdays[0]!)
  const mine = t.slots.filter((s) => s.teacher_id === t.mine)
  const section = batch || t.batches[0]?.id
  const name = (id: string) => t.periods.find((p) => p.id === id)?.name
  if (!t.periods.length || (!own && !t.batches.length))
    return (
      <Page title="Timetable" action={can && <button className="main" onClick={() => setPeriods(true)}>Set up periods</button>}>
        <div className="empty"><p>{!t.periods.length ? (can ? 'Set up the periods of a school day first, with their times and breaks.' : 'The timetable is not ready yet.') : 'Create sections for this year first.'}</p></div>
        {periods && <Periods list={t.periods} onClose={() => setPeriods(false)} onDone={() => { setPeriods(false); void reload() }} />}
      </Page>
    )
  return (
    <Page title="Timetable" note={own ? 'The periods you teach.' : undefined} action={can && !editing && <div className="actions"><button onClick={() => setPeriods(true)}>Change periods</button><button className="main" onClick={() => { setView('day'); setEditing(true) }}>Change {WEEKDAYS[weekday]}</button></div>}>
      {!own && !editing && <Tabs label="View" value={view} onChange={setView} options={[{ value: 'day', label: 'All sections' }, { value: 'section', label: 'One section' }, ...(mine.length ? [{ value: 'mine' as const, label: 'My periods' }] : [])]} />}
      {t.clashes.length > 0 && (
        <div className="notice"><b>{t.clashes.length === 1 ? 'A teacher is' : `${t.clashes.length} times a teacher is`} in two sections at once</b>
          <ul>{t.clashes.slice(0, 8).map((c) => <li key={`${c.weekday}${c.periodId}${c.teacher}`}>{c.teacher}: {WEEKDAYS[c.weekday]}, {name(c.periodId)}, {c.sections.join(' and ')}</li>)}</ul>
          {t.clashes.length > 8 && <p>And {t.clashes.length - 8} more.</p>}
        </div>
      )}
      {view === 'mine' && <Week {...t} slots={mine} show="section" />}
      {view === 'section' && <>
        <div className="filters"><select aria-label="Section" value={section} onChange={(e) => setBatch(e.target.value)}>{t.batches.map((b) => <option key={b.id} value={b.id}>{b.section}</option>)}</select></div>
        <Week {...t} slots={t.slots.filter((s) => s.batch_id === section)} show="teacher" />
      </>}
      {view === 'day' && (editing
        ? <EditDay key={weekday} t={t} weekday={weekday} onClose={() => setEditing(false)} onDone={async () => { await reload(); setEditing(false) }} />
        : <>
          <Tabs label="Day" value={weekday} onChange={setPicked} options={t.weekdays.map((d) => ({ value: d, label: WEEKDAYS[d]! }))} />
          <div className="scroll sheet week" tabIndex={0} role="region" aria-label={WEEKDAYS[weekday]}>
            <table><thead><tr><th scope="col">Section</th><Head periods={t.periods} /></tr></thead>
              <tbody>{t.batches.map((b) => (
                <tr key={b.id}><th scope="row">{b.section}</th>{t.periods.map((p) => {
                  const s = t.slots.find((x) => x.batch_id === b.id && x.weekday === weekday && x.period_id === p.id)
                  return <td key={p.id} className={p.is_break ? 'off' : ''}>{s && <span className="slot">{s.subject}<small>{s.teacher ?? 'No teacher'}</small></span>}</td>
                })}</tr>
              ))}</tbody></table>
          </div>
        </>)}
      {periods && <Periods list={t.periods} onClose={() => setPeriods(false)} onDone={() => { setPeriods(false); void reload() }} />}
    </Page>
  )
}

function EditDay({ t, weekday, onClose, onDone }: { t: any; weekday: number; onClose: () => void; onDone: () => Promise<void> }) {
  const key = (b: string, p: string) => `${b}/${p}`
  const [v, set] = useState<Record<string, string>>(Object.fromEntries(t.slots.filter((s: Slot) => s.weekday === weekday).map((s: Slot) => [key(s.batch_id, s.period_id), s.subject_id])))
  const [also, setAlso] = useState<number[]>([])
  const s = useSave()
  const toast = useToast()
  return <>
    <h2>{WEEKDAYS[weekday]}</h2>
    <p className="hint">Teachers come from each section’s subject list. Change them in Sections.</p>
    <div className="scroll sheet week" tabIndex={0} role="region" aria-label={`Change ${WEEKDAYS[weekday]}`}>
      <table><thead><tr><th scope="col">Section</th><Head periods={t.periods} /></tr></thead>
        <tbody>{t.batches.map((b: any) => (
          <tr key={b.id}><th scope="row">{b.section}</th>{t.periods.map((p: Period) => (
            <td key={p.id} className={p.is_break ? 'off' : ''}>{!p.is_break && (<>
              <select aria-label={`${b.section}, ${p.name}`} value={v[key(b.id, p.id)] ?? ''} onChange={(e) => set({ ...v, [key(b.id, p.id)]: e.target.value })}>
                <option value="" />{b.subjects.map((j: any) => <option key={j.id} value={j.id}>{j.name}</option>)}
              </select>
              {v[key(b.id, p.id)] && <small>{b.subjects.find((j: any) => j.id === v[key(b.id, p.id)])?.teacher || 'No teacher'}</small>}
            </>)}</td>
          ))}</tr>
        ))}</tbody></table>
    </div>
    <fieldset className="checks after"><legend>Use the same for these days too</legend>
      {t.weekdays.filter((d: number) => d !== weekday).map((d: number) => <label key={d}><input type="checkbox" checked={also.includes(d)} onChange={(e) => setAlso(e.target.checked ? [...also, d] : also.filter((x) => x !== d))} />{WEEKDAYS[d]}</label>)}
    </fieldset>
    {also.length > 0 && <p className="notice">This replaces everything already on {also.map((d) => WEEKDAYS[d]).join(', ')}.</p>}
    <Problem error={s.error} />
    <p className="actions"><button onClick={onClose}>Cancel</button><button className="main" disabled={s.busy} onClick={() => s.run(async () => {
      await api('PUT', '/timetable/days', { weekdays: [weekday, ...also], slots: Object.entries(v).filter(([, x]) => x).map(([k, subjectId]) => { const [batchId, periodId] = k.split('/'); return { batchId, periodId, subjectId } }) })
      toast('Timetable saved')
      await onDone()
    })}>{s.busy ? 'Saving…' : 'Save timetable'}</button></p>
  </>
}

function Periods({ list, onClose, onDone }: { list: Period[]; onClose: () => void; onDone: () => void }) {
  const [v, set] = useState(list.length ? list.map((p) => ({ id: p.id as string | null, name: p.name, startsAt: p.starts_at, endsAt: p.ends_at, isBreak: p.is_break })) : [{ id: null as string | null, name: 'Period 1', startsAt: '09:00', endsAt: '09:45', isBreak: false }])
  const s = useSave()
  const toast = useToast()
  const change = (i: number, x: Partial<(typeof v)[number]>) => set(v.map((p, j) => (j === i ? { ...p, ...x } : p)))
  const gone = list.filter((p) => !v.some((x) => x.id === p.id))
  return (
    <Dialog title="Periods of a school day" onClose={onClose}>
      <ul className="periods">{v.map((p, i) => (
        <li key={p.id ?? `new${i}`}>
          <input aria-label={`Name of period ${i + 1}`} value={p.name} onChange={(e) => change(i, { name: e.target.value })} />
          <input type="time" aria-label={`${p.name} starts`} value={p.startsAt} onChange={(e) => change(i, { startsAt: e.target.value })} />
          <input type="time" aria-label={`${p.name} ends`} value={p.endsAt} onChange={(e) => change(i, { endsAt: e.target.value })} />
          <label><input type="checkbox" checked={p.isBreak} onChange={(e) => change(i, { isBreak: e.target.checked })} />Break</label>
          <button className="icon" aria-label={`Remove ${p.name}`} onClick={() => set(v.filter((_, j) => j !== i))}><X /></button>
        </li>
      ))}</ul>
      <button className="add" onClick={() => set([...v, { id: null, name: `Period ${v.filter((p) => !p.isBreak).length + 1}`, startsAt: v.at(-1)?.endsAt ?? '09:00', endsAt: '', isBreak: false }])}><Plus />Add period</button>
      {gone.length > 0 && <p className="notice">Removing {gone.map((p) => p.name).join(', ')} also clears those lessons from the timetable.</p>}
      <Problem error={s.error} />
      <footer><button className="main" disabled={s.busy} onClick={() => s.run(async () => { await api('PUT', '/timetable/periods', { periods: v }); toast('Periods saved'); onDone() })}>Save periods</button></footer>
    </Dialog>
  )
}
