import { useState } from 'react'
import { Link } from 'react-router'
import { api } from '../api'
import { rupees } from '../money'
import { Confirm, Page, Panel, Problem, Select, useLoad, useMe, useSave, useToast } from '../ui'

type Student = { id: string; name: string; admission_no: string; is_here: boolean; leaves_after: boolean; next: string | null; due_paise: number }
type Section = { id: string; name: string; standard_id: string; class: string; after: string; students: Student[] }
type Target = { id: string; name: string; standard_id: string; section: string }
type Year = { id: string; name: string; starts_on: string }
type Plan = { year: Year | null; next: Year | null; targets: Target[]; sections: Section[] }

const LEAVES = 'leaves'
// `Map.groupBy` is missing on older phones.
function group<T>(list: T[], by: (x: T) => string) {
  const m = new Map<string, T[]>()
  for (const x of list) m.set(by(x), [...(m.get(by(x)) ?? []), x])
  return m
}
const people = (n: number) => `${n} ${n === 1 ? 'student' : 'students'}`

/** Once a year: everyone is already placed in the next class, and the school changes only the exceptions. */
export function Promote() {
  const { data, error, reload } = useLoad<Plan>('/promotion')
  const { me } = useMe()
  // Only what was changed here. Everyone else has the suggested place.
  const [changed, setChanged] = useState<Record<string, string>>({})
  const [carry, setCarry] = useState(false)
  const [saving, setSaving] = useState<Section[]>()
  const s = useSave()
  const toast = useToast()
  if (!data) return <Page title="Move to next year"><Problem error={error} /></Page>
  const { year, next, targets, sections } = data
  if (!year) return <Page title="Move to next year"><p className="empty">Add this school year first, in <Link to="/school/years">School settings</Link>.</p></Page>

  const suggested = (b: Section) => {
    // Already reviewed once: whoever is left was left on purpose.
    if (b.students.some((x) => !x.is_here || x.leaves_after)) return ''
    if (b.after === 'end') return LEAVES
    const after = targets.filter((t) => t.standard_id === b.after)
    return (after.find((t) => t.name.toLowerCase() === b.name.toLowerCase()) ?? (after.length === 1 ? after[0] : undefined))?.id ?? ''
  }
  const placeOf = (b: Section, x: Student) => changed[x.id] ?? (x.leaves_after ? LEAVES : suggested(b))
  const here = (b: Section) => b.students.filter((x) => x.is_here)
  const put = (list: Student[], to: (i: number) => string) => setChanged({ ...changed, ...Object.fromEntries(list.map((x, i) => [x.id, to(i)])) })
  const sectionName = new Map(targets.map((t) => [t.id, t.section]))
  /** "27 to Class 2 A, 1 leaves" */
  const says = (b: Section) => {
    const moved = b.students.length - here(b).length
    const parts = [...group(here(b), (x) => placeOf(b, x))].sort((p, q) => q[1].length - p[1].length)
      .map(([to, list]) => to === LEAVES ? `${list.length} leaving` : to ? `${list.length} to ${sectionName.get(to)}` : `${list.length} not decided`)
    return [...(moved ? [`${moved} moved`] : []), ...parts].join(', ') || 'No students'
  }
  /** What saving would do for these sections. */
  const work = (list: Section[]) => list.map((b) => {
    const at = here(b).map((x) => ({ x, to: placeOf(b, x) }))
    return {
      b, owing: at.filter((p) => p.to && p.to !== LEAVES && p.x.due_paise > 0).map((p) => p.x),
      moves: at.filter((p) => p.to && p.to !== LEAVES).map((p) => ({ studentId: p.x.id, toBatchId: p.to })),
      leaving: at.filter((p) => p.to === LEAVES && !p.x.leaves_after).map((p) => p.x.id),
      undecided: at.filter((p) => !p.to && p.x.leaves_after).map((p) => p.x.id),
    }
  }).filter((w) => w.moves.length + w.leaving.length + w.undecided.length)
  const all = work(sections)
  const now = work(saving ?? [])
  const owing = me.school!.modules.includes('fees') ? now.flatMap((w) => w.owing) : []
  const moving = now.reduce((n, w) => n + w.moves.length, 0)
  const leaving = now.reduce((n, w) => n + w.leaving.length, 0)
  const waiting = sections.flatMap((b) => here(b).filter((x) => !placeOf(b, x))).length
  const missing = sections.filter((b) => !targets.some((t) => t.standard_id === b.standard_id && t.name.toLowerCase() === b.name.toLowerCase())).length
  const prepare = () => s.run(async () => { const r = await api('POST', '/years/prepare', { afterYearId: year.id }); toast(`${r.added} sections added`); await reload() })
  // One section at a time, so that a problem in one leaves the finished ones saved.
  const save = async () => {
    try {
      for (const { b, moves, leaving, undecided } of now) await api('POST', `/promotion/${b.id}`, { moves, leaving, undecided, carryDues: carry })
      toast('Saved')
      setSaving(undefined)
      setChanged({})
    } finally { await reload() }
  }
  const options = [...targets.map((t) => ({ value: t.id, label: t.section })), { value: LEAVES, label: 'Leaves the school' }]
  const classes = [...group(sections, (b) => b.standard_id).values()]

  return (
    <Page title="Move to next year" note={next && targets.length ? `From ${year.name} to ${next.name}` : `After ${year.name}`}>
      <Problem error={s.error ?? error} />
      {!targets.length ? <div className="narrow">
        <p>First, make the next year ready. It gets the same sections and the same teachers as this year. You can change, add or remove sections afterwards.</p>
        <p className="after"><button className="main" disabled={s.busy || !sections.length} onClick={prepare}>{s.busy ? 'Saving…' : 'Make the next year ready'}</button></p>
      </div> : <>
        <p>Everyone is already placed in their next class. <b>Change only the students who are different</b>: someone who repeats the year, changes section or leaves.</p>
        <p className="hint">Open <Link to="/sections">Sections</Link> to change next year’s sections and teachers{me.access.fees === 'edit' && <>, and <Link to="/fees">Fee structures</Link> to copy the fees</>}.{missing > 0 && <> {missing} of this year’s sections {missing === 1 ? 'is' : 'are'} not in {next!.name}. <button className="quiet" disabled={s.busy} onClick={prepare}>Copy {missing === 1 ? 'it' : 'them'}</button></>}</p>
        <div className="places after">{classes.map((same) => {
          const after = targets.filter((t) => t.standard_id === same[0]!.after)
          const mixed = same.flatMap(here).sort((a, b) => a.name.localeCompare(b.name))
          return (
            <div key={same[0]!.standard_id}>
              {same.length > 1 && after.length > 1 && mixed.length > 0 && <p className="actions after">
                <span>{same[0]!.class}:</span>
                <button onClick={() => put(mixed, (i) => after[i % after.length]!.id)}>Mix the sections</button>
                <button onClick={() => setChanged(Object.fromEntries(Object.entries(changed).filter(([id]) => !mixed.some((x) => x.id === id))))}>Keep them together</button>
              </p>}
              {same.map((b) => (
                <Panel key={b.id} title={`${b.class} ${b.name}`} note={says(b)}>
                  {here(b).length > 0 && <div className="narrow"><Select label="Everyone in this section" blank="Not decided" value={here(b).every((x) => placeOf(b, x) === placeOf(b, here(b)[0]!)) ? placeOf(b, here(b)[0]!) : 'mixed'}
                    options={[...(here(b).some((x) => placeOf(b, x) !== placeOf(b, here(b)[0]!)) ? [{ value: 'mixed', label: 'Different places' }] : []), ...options]} onChange={(to) => to !== 'mixed' && put(here(b), () => to)} /></div>}
                  <ul className="split">{b.students.map((x) => (
                    <li key={x.id}><span>{x.name}<small>{x.admission_no}{x.due_paise > 0 && me.access.fees !== 'none' && <>, <Link to={`/students/${x.id}/fees`}>{rupees(x.due_paise)} unpaid</Link></>}</small></span>
                      {x.is_here ? <select aria-label={`Next place for ${x.name}`} value={placeOf(b, x)} onChange={(e) => put([x], () => e.target.value)}>
                        <option value="">Not decided</option>{options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                      </select> : <span>Moved to <Link to={`/students/${x.id}`}>{x.next}</Link></span>}</li>
                  ))}</ul>
                  {work([b]).length > 0 && <p className="after"><button onClick={() => setSaving([b])}>Save only {b.class} {b.name}</button></p>}
                </Panel>
              ))}
            </div>
          )
        })}</div>
        {waiting > 0 && <p className="notice after">{people(waiting)} not decided yet. The new year can start only when everyone has a place.</p>}
        {all.length > 0 ? <p className="after"><button className="main" onClick={() => setSaving(sections)}>Review and save all</button></p>
          : waiting === 0 && <p className="notice after">Everyone has a place. On the first day of {next!.name}, start it in <Link to="/school/years">School settings</Link>.</p>}
      </>}
      {saving && <Confirm title="Save these places?" action="Save" danger={false} onClose={() => setSaving(undefined)} onYes={save}>
        <ul>
          {moving > 0 && <li>{people(moving)} will move to {next!.name}. They stay in today’s section until this year ends.</li>}
          {leaving > 0 && <li>{people(leaving)} will leave. Their exit is recorded when you start {next!.name}.</li>}
        </ul>
        <p className="after">You can still change one student later, with Change section on their page.</p>
        {owing.length > 0 && <label className="switch notice after"><input type="checkbox" checked={carry} onChange={(e) => setCarry(e.target.checked)} /><span><b>Carry unpaid fees forward</b><small>{owing.length} moving {owing.length === 1 ? 'student owes' : 'students owe'} {rupees(owing.reduce((n, x) => n + x.due_paise, 0))}. It stays on their account next year.</small></span></label>}
      </Confirm>}
    </Page>
  )
}
