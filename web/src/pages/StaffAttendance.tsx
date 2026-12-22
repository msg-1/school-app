import { useEffect, useState } from 'react'
import { api, day, today } from '../api'
import { Page, Problem, useCan, useLoad, useSave, useToast } from '../ui'

const STATUS = { present: ['P', 'Present'], half: ['H', 'Half day'], absent: ['A', 'Absent'], leave: ['L', 'Leave'] } as const
const KEYS = Object.entries(STATUS)
/** An empty status is someone not marked, as on a holiday. */
type Mark = { status: string; remarks: string }

export function StaffAttendance() {
  const [date, setDate] = useState(today())
  const { data, error, reload } = useLoad(`/staff-attendance?date=${date}`)
  const [marks, setMarks] = useState<Record<string, Mark>>({})
  const saved = !!data?.staff.some((s: any) => s.status)
  // A working day starts with everyone present, and a day off with nobody marked.
  useEffect(() => { if (data) setMarks(Object.fromEntries(data.staff.map((s: any) => [s.id, { status: s.status ?? (data.off || saved ? '' : 'present'), remarks: s.remarks }]))) }, [data])
  const can = useCan('staff_attendance')
  const s = useSave()
  const toast = useToast()
  const set = (id: string, m: Partial<Mark>) => setMarks({ ...marks, [id]: { ...marks[id]!, ...m } })
  const all = (status: string) => setMarks(Object.fromEntries(Object.entries(marks).map(([id, m]) => [id, { ...m, status }])))
  const marked = Object.entries(marks).filter(([, m]) => m.status)
  const count = (k: string) => marked.filter(([, m]) => m.status === k).length
  const isHoliday = data?.off && !marked.length
  return (
    <Page title="Staff attendance" note={day(date)}>
      <div className="register-bar">
        <input type="date" aria-label="Day" max={today()} value={date} onChange={(e) => e.target.value && setDate(e.target.value)} />
        {data && can && <span>
          <button onClick={() => all('present')}>All present</button><button onClick={() => all('absent')}>All absent</button>
          {data.off && !saved && <button aria-pressed={!marked.length} className={isHoliday ? 'main' : ''} onClick={() => all('')}>Holiday</button>}
        </span>}
      </div>
      <Problem error={error} />
      {isHoliday && <p className="notice"><b>Holiday: {data.off}.</b> Nobody needs to be marked. If someone came to work, choose a letter for them.</p>}
      {data && !data.off && !saved && <p className="notice">{can ? 'Not saved yet. Everyone starts as present.' : 'Not taken yet.'}</p>}
      {data && (saved || can) && <>
        <ul className="letters-key">{KEYS.map(([k, [letter, name]]) => <li key={k} className={k}><b>{letter}</b>{name}<strong>{count(k)}</strong></li>)}</ul>
        <ul className="staff-day">
          {data.staff.filter((p: any) => marks[p.id]).map((p: any) => (
            <li key={p.id}><b>{p.name}</b>
              <span className="letters" role="radiogroup" aria-label={`${p.name}, attendance`}>{KEYS.map(([k, [letter, name]]) => (
                <label key={k} className={k} title={name}><input type="radio" name={p.id} aria-label={name} disabled={!can} checked={marks[p.id]!.status === k} onChange={() => set(p.id, { status: k })} />{letter}</label>
              ))}</span>
              <input aria-label={`${p.name}, remarks`} placeholder="Remarks" maxLength={120} disabled={!can} value={marks[p.id]!.remarks} onChange={(e) => set(p.id, { remarks: e.target.value })} />
            </li>
          ))}
        </ul>
      </>}
      <Problem error={s.error} />
      {data && can && <p className="after"><button className="main" disabled={s.busy || !marked.length} onClick={() => s.run(async () => {
        await api('PUT', '/staff-attendance', { date, marks: marked.map(([staffId, m]) => ({ staffId, ...m })) })
        toast('Staff attendance saved')
        await reload()
      })}>{s.busy ? 'Saving…' : 'Save attendance'}</button></p>}
    </Page>
  )
}
