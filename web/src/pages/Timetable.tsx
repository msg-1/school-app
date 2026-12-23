import { Plus, Printer, X } from 'lucide-react'
import { useRef, useState } from 'react'
import { api, today, WEEKDAYS } from '../api'
import { newKey } from '../money'
import { Page, Problem, SaveBar, Tabs, useCan, useLoad, useMe, useSave, useToast } from '../ui'

type Period = { id: string; name: string; starts_at: string; ends_at: string; is_break: boolean }
type Slot = { batch_id: string; weekday: number; period_id: string; subject_id: string; subject: string; teacher_id: string | null; teacher: string | null; section: string }
type Subject = { id: string; name: string; teacher_id: string | null; teacher: string | null }
type Batch = { id: string; section: string; subjects: Subject[] }
type Table = { weekdays: number[]; periods: Period[]; slots: Slot[]; mine: string; batches: Batch[]; clashes: { teacher: string; weekday: number; periodId: string; sections: string[] }[] }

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
  const { data: t, error, reload } = useLoad<Table>('/timetable')
  const can = useCan('timetable')
  const { me } = useMe()
  const own = me.access.timetable === 'own'
  const [view, setView] = useState<'all' | 'section' | 'teacher'>('all')
  const [batch, setBatch] = useState('')
  const [teacher, setTeacher] = useState('')
  // A new grid starts from what was saved.
  const [turn, setTurn] = useState(0)
  if (!t) return <Page title="Timetable"><Problem error={error} />{!error && <p className="wait">Loading…</p>}</Page>
  if (own) return (
    <Page title="Timetable" note={`${t.slots.length} ${t.slots.length === 1 ? 'period' : 'periods'} a week`} action={t.slots.length > 0 && <Print />}>
      <h2>My schedule</h2>
      {t.slots.length ? <Week {...t} slots={t.slots} show="section" /> : <p className="faint">You have no periods yet.</p>}
    </Page>
  )
  if (!t.batches.length || (!can && !t.periods.length))
    return <Page title="Timetable"><div className="empty"><p>{t.batches.length ? 'The timetable is not ready yet.' : 'Create sections for this year first.'}</p></div></Page>
  const teachers = teachersOf(t.batches)
  const [section, person] = [batch || t.batches[0]!.id, teacher || (teachers.some(([id]) => id === t.mine) ? t.mine : teachers[0]?.[0])]
  const lessons = t.slots.filter((s) => s.teacher_id === person)
  return (
    <Page title="Timetable" note={view === 'all' ? (can ? 'Change any box. Nothing is kept until you save.' : undefined) : undefined} action={view !== 'all' && <Print />}>
      <Tabs label="View" value={view} onChange={setView} options={[{ value: 'all', label: can ? 'All sections (edit)' : 'All sections' }, { value: 'section', label: 'By section' }, { value: 'teacher', label: 'By teacher' }]} />
      {/* Stays on the page, so that looking at another view does not lose changes. */}
      <div hidden={view !== 'all'}><Grid key={turn} t={t} can={can} onSaved={async () => { await reload(); setTurn(turn + 1) }} onCancel={() => setTurn(turn + 1)} /></div>
      {view === 'section' && <>
        <div className="filters"><select aria-label="Section" value={section} onChange={(e) => setBatch(e.target.value)}>{t.batches.map((b) => <option key={b.id} value={b.id}>{b.section}</option>)}</select></div>
        <h2>{t.batches.find((b) => b.id === section)?.section}</h2>
        <Week {...t} slots={t.slots.filter((s) => s.batch_id === section)} show="teacher" />
      </>}
      {view === 'teacher' && (person ? <>
        <div className="filters"><select aria-label="Teacher" value={person} onChange={(e) => setTeacher(e.target.value)}>{teachers.map(([id, name]) => <option key={id} value={id}>{name}{id === t.mine ? ' (you)' : ''}</option>)}</select></div>
        <h2>{teachers.find(([id]) => id === person)?.[1]}</h2>
        <p>{lessons.length} {lessons.length === 1 ? 'period' : 'periods'} a week, {t.weekdays.length * t.periods.filter((p) => !p.is_break).length - new Set(lessons.map((s) => `${s.weekday}/${s.period_id}`)).size} free.</p>
        <Week {...t} slots={lessons} show="section" />
      </> : <p className="faint">No subject has a teacher yet. Give them in Sections.</p>)}
    </Page>
  )
}

const Print = () => <button onClick={() => window.print()}><Printer />Print</button>
/** Everyone who teaches some section, by name. */
const teachersOf = (batches: Batch[]) => [...new Map(batches.flatMap((b) => b.subjects).filter((s) => s.teacher_id).map((s) => [s.teacher_id!, s.teacher!]))].sort((a, b) => a[1].localeCompare(b[1]))

type Draft = { key: string; id: string | null; name: string; startsAt: string; endsAt: string; isBreak: boolean }
const cell = (d: number, b: string, p: string) => `${d}/${b}/${p}`

/** The whole school for one day: periods across, sections down. Periods, times, breaks and subjects are changed in place and saved together. */
function Grid({ t, can, onSaved, onCancel }: { t: Table; can: boolean; onSaved: () => Promise<void>; onCancel: () => void }) {
  const now = new Date(today()).getUTCDay()
  const [day, setDay] = useState(t.weekdays.includes(now) ? now : t.weekdays[0]!)
  const [was, setWas] = useState<Draft[]>(() => t.periods.map((p) => ({ key: p.id, id: p.id, name: p.name, startsAt: p.starts_at, endsAt: p.ends_at, isBreak: p.is_break })))
  const [periods, setPeriods] = useState(was)
  const [saved] = useState<Record<string, string>>(() => Object.fromEntries(t.slots.map((s) => [cell(s.weekday, s.batch_id, s.period_id), s.subject_id])))
  const [cells, setCells] = useState(saved)
  /** What the server holds for each day saved in this attempt, for trying again after a later day failed. */
  const there = useRef<Record<number, { batchId: string; periodId: string; subjectId: string }[]>>({})
  const s = useSave()
  const toast = useToast()
  const change = (key: string, x: Partial<Draft>) => setPeriods(periods.map((p) => (p.key === key ? { ...p, ...x } : p)))
  const teaching = periods.filter((p) => !p.isBreak)
  const at = (d: number, b: string, p: string) => cells[cell(d, b, p)] ?? ''
  const changedOn = (d: number) => t.batches.reduce((n, b) => n + teaching.filter((p) => at(d, b.id, p.key) !== (saved[cell(d, b.id, p.key)] ?? '')).length, 0)
  const periodChanges = periods.filter((p) => JSON.stringify(p) !== JSON.stringify(was.find((w) => w.key === p.key))).length + was.filter((w) => !periods.some((p) => p.key === w.key)).length
  const changes = periodChanges + t.weekdays.reduce((n, d) => n + changedOn(d), 0)
  const subject = (b: Batch, p: string) => b.subjects.find((x) => x.id === at(day, b.id, p))
  const teachers = teachersOf(t.batches)
  const lost = was.filter((w) => !periods.some((p) => p.key === w.key && !p.isBreak) && !w.isBreak && Object.keys(saved).some((k) => k.endsWith(`/${w.key}`)))
  const copy = (to: string) => {
    const days = to === 'all' ? t.weekdays.filter((d) => d !== day) : [Number(to)]
    const next = { ...cells }
    for (const d of days) for (const b of t.batches) for (const p of teaching) next[cell(d, b.id, p.key)] = at(day, b.id, p.key)
    setCells(next)
    toast(`Copied to ${days.length > 1 ? 'the other days' : WEEKDAYS[days[0]!]}. Save to keep it.`)
  }
  const save = () => s.run(async () => {
    let ids = periods.map((p) => p.id)
    if (periodChanges) {
      ids = (await api<{ ids: string[] }>('PUT', '/timetable/periods', { periods: periods.map(({ key: _, ...p }) => p), known: was.map((p) => p.id) })).ids
      // If a day fails below, trying again must not add the new periods twice.
      const kept = periods.map((p, i) => ({ ...p, id: ids[i]! }))
      setPeriods(kept)
      setWas(kept)
    }
    const idOf = new Map(periods.map((p, i) => [p.key, ids[i]!]))
    // Subjects went away with a period that was removed or became a break.
    const gone = new Set(t.periods.map((p) => p.id).filter((x) => !teaching.some((p) => idOf.get(p.key) === x)))
    for (const d of t.weekdays.filter(changedOn)) {
      const slots = t.batches.flatMap((b) => teaching.filter((p) => at(d, b.id, p.key)).map((p) => ({ batchId: b.id, periodId: idOf.get(p.key)!, subjectId: at(d, b.id, p.key) })))
      const known = there.current[d] ?? t.slots.filter((x) => x.weekday === d).map((x) => ({ batchId: x.batch_id, periodId: x.period_id, subjectId: x.subject_id }))
      await api('PUT', '/timetable/days', { weekdays: [d], slots, known: known.filter((x) => !gone.has(x.periodId)).map((x) => ({ ...x, weekday: d })) })
      there.current[d] = slots
    }
    toast('Timetable saved')
    await onSaved()
  })
  const clashes = t.clashes.filter((c) => c.weekday !== day)
  return (
    <>
      <div className="register-bar">
        <Tabs label="Day" value={day} onChange={setDay} options={t.weekdays.map((d) => ({ value: d, label: `${WEEKDAYS[d]}${can && changedOn(d) ? ' •' : ''}` }))} />
        {can && teaching.length > 0 && <select aria-label={`Copy ${WEEKDAYS[day]} to`} value="" onChange={(e) => copy(e.target.value)}><option value="">Copy {WEEKDAYS[day]} to…</option><option value="all">All other days</option>{t.weekdays.filter((d) => d !== day).map((d) => <option key={d} value={d}>{WEEKDAYS[d]}</option>)}</select>}
      </div>
      {clashes.length > 0 && <p className="hint after">A teacher is also in two sections at once on {[...new Set(clashes.map((c) => WEEKDAYS[c.weekday]))].join(', ')}.</p>}
      <div className={can ? 'scroll sheet week grid' : 'scroll sheet week'} tabIndex={0} role="region" aria-label={WEEKDAYS[day]}>
        <table>
          <thead><tr><th scope="col">Section</th>
            {can ? periods.map((p, i) => (
              <th key={p.key} scope="col" className={p.isBreak ? 'off' : ''}>
                <span className="period"><input aria-label={`Name of period ${i + 1}`} value={p.name} onChange={(e) => change(p.key, { name: e.target.value })} /><button className="icon" aria-label={`Remove ${p.name}`} onClick={() => setPeriods(periods.filter((x) => x.key !== p.key))}><X /></button></span>
                <input type="time" aria-label={`${p.name} starts`} value={p.startsAt} onChange={(e) => change(p.key, { startsAt: e.target.value })} />
                <input type="time" aria-label={`${p.name} ends`} value={p.endsAt} onChange={(e) => change(p.key, { endsAt: e.target.value })} />
                <label><input type="checkbox" checked={p.isBreak} onChange={(e) => change(p.key, { isBreak: e.target.checked })} />Break</label>
              </th>
            )) : <Head periods={t.periods} />}
            {can && <th scope="col"><button onClick={() => setPeriods([...periods, { key: newKey(), id: null, name: `Period ${teaching.length + 1}`, startsAt: periods.at(-1)?.endsAt ?? '09:00', endsAt: '', isBreak: false }])}><Plus />Add period</button></th>}
          </tr></thead>
          <tbody>{t.batches.map((b) => (
            <tr key={b.id}><th scope="row">{b.section}</th>
              {periods.map((p) => {
                if (p.isBreak) return <td key={p.key} className="off" />
                const x = subject(b, p.key)
                const also = x?.teacher_id ? t.batches.filter((o) => o.id !== b.id && subject(o, p.key)?.teacher_id === x.teacher_id).map((o) => o.section) : []
                return (
                  <td key={p.key} className={also.length ? 'clash' : at(day, b.id, p.key) !== (saved[cell(day, b.id, p.key)] ?? '') ? 'changed' : ''}>
                    {can ? <select aria-label={`${b.section}, ${p.name}`} value={at(day, b.id, p.key)} onChange={(e) => setCells({ ...cells, [cell(day, b.id, p.key)]: e.target.value })}><option value="">Free</option>{b.subjects.map((j) => <option key={j.id} value={j.id}>{j.name}</option>)}</select> : x && <span className="slot">{x.name}</span>}
                    {x && <small>{x.teacher || 'No teacher'}</small>}{also.length > 0 && <small className="bad">Also in {also.join(', ')}</small>}
                  </td>
                )
              })}{can && <td />}</tr>
          ))}</tbody>
          {teaching.length > 0 && <tfoot><tr><th scope="row">Free teachers</th>{periods.map((p) => <td key={p.key} className={p.isBreak ? 'off' : ''}>{!p.isBreak && <small>{teachers.filter(([id]) => !t.batches.some((b) => subject(b, p.key)?.teacher_id === id)).map(([, name]) => name).join(', ') || 'Nobody'}</small>}</td>)}{can && <td />}</tr></tfoot>}
        </table>
      </div>
      {!periods.length && <p className="notice">Add the periods of a school day first, with their times and breaks.</p>}
      {can && <p className="hint after">Teachers come from each section’s subjects. Change them in Sections. A red box means that the teacher is in two sections at once. You can still save.</p>}
      {lost.length > 0 && <p className="notice">{lost.map((p) => p.name).join(', ')} will also lose {lost.length === 1 ? 'its' : 'their'} subjects on every day.</p>}
      <Problem error={s.error} />
      {can && changes > 0 && <SaveBar changes={changes} busy={s.busy} onSave={save} onCancel={onCancel} />}
    </>
  )
}
