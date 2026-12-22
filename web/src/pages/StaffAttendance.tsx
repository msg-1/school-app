import { useEffect, useState } from 'react'
import { api, day, today } from '../api'
import { Page, Problem, useCan, useLoad, useSave, useToast } from '../ui'

const STATUS = { present: 'Present', half: 'Half day', absent: 'Absent', leave: 'On leave' }
type Mark = { status: string; remarks: string }

export function StaffAttendance() {
  const [date, setDate] = useState(today())
  const { data, error, reload } = useLoad(`/staff-attendance?date=${date}`)
  const [marks, setMarks] = useState<Record<string, Mark>>({})
  const saved = !!data?.staff.some((s: any) => s.status)
  useEffect(() => { if (data) setMarks(Object.fromEntries(data.staff.map((s: any) => [s.id, { status: s.status ?? 'present', remarks: s.remarks }]))) }, [data])
  const can = useCan('staff_attendance')
  const s = useSave()
  const toast = useToast()
  const set = (id: string, m: Partial<Mark>) => setMarks({ ...marks, [id]: { ...marks[id]!, ...m } })
  return (
    <Page title="Staff attendance" note={day(date)}>
      <div className="filters"><input type="date" aria-label="Day" max={today()} value={date} onChange={(e) => e.target.value && setDate(e.target.value)} /></div>
      <Problem error={error} />
      {data?.off && <p className="notice">This is a day off: {data.off.toLowerCase()}. You can still record who came.</p>}
      {data && !saved && <p className="notice">{can ? 'Not taken yet. Everyone starts as present.' : 'Not taken yet.'}</p>}
      {data && (saved || can) && <ul className="staff-day">
        {data.staff.filter((p: any) => marks[p.id]).map((p: any) => (
          <li key={p.id}><b>{p.name}</b>
            <select aria-label={`${p.name}, attendance`} className={marks[p.id]!.status} disabled={!can} value={marks[p.id]!.status} onChange={(e) => set(p.id, { status: e.target.value })}>{Object.entries(STATUS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
            <input aria-label={`${p.name}, remarks`} placeholder="Remarks" maxLength={120} disabled={!can} value={marks[p.id]!.remarks} onChange={(e) => set(p.id, { remarks: e.target.value })} />
          </li>
        ))}
      </ul>}
      <Problem error={s.error} />
      {data && can && <p className="after"><button className="main" disabled={s.busy} onClick={() => s.run(async () => {
        await api('PUT', '/staff-attendance', { date, marks: Object.entries(marks).map(([staffId, m]) => ({ staffId, ...m })) })
        toast('Staff attendance saved')
        await reload()
      })}>{s.busy ? 'Saving…' : 'Save staff attendance'}</button></p>}
    </Page>
  )
}
