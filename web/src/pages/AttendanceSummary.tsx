import { useState } from 'react'
import { Link } from 'react-router'
import { day, today } from '../api'
import { Page, Problem, useLoad } from '../ui'

const share = (part: number, all: number) => (all ? `${Math.round((part / all) * 100)}%` : '')

export function AttendanceSummary() {
  const [date, setDate] = useState(today())
  const { data, error } = useLoad(`/attendance/summary?date=${date}`)
  const add = (k: string) => data?.sections.reduce((n: number, s: any) => n + s[k], 0) ?? 0
  const [present, absent] = [add('present'), add('absent')]
  const waiting = data?.sections.filter((s: any) => !s.taken && s.students).length
  return (
    <Page title="Attendance summary" note={day(date)}>
      <div className="filters"><input type="date" aria-label="Day" max={today()} value={date} onChange={(e) => e.target.value && setDate(e.target.value)} /></div>
      <Problem error={error} />
      {!data && !error && <p className="wait">Loading…</p>}
      {data?.off && <p className="notice">No school on this day: {data.off.toLowerCase()}.</p>}
      {data && !data.off && <>
        {waiting > 0 && <p className="notice">{waiting} {waiting === 1 ? 'section has' : 'sections have'} not taken attendance.</p>}
        {data.sections.length ? (
          <div className="scroll" tabIndex={0} role="region" aria-label="Sections"><table className="summary">
            <thead><tr><th>Section</th><th>Students</th><th>Attendance</th><th>Present</th><th>Absent</th><th>Present %</th><th>Absent %</th></tr></thead>
            <tbody>{data.sections.map((s: any) => (
              <tr key={s.id}><th scope="row"><Link to={`/attendance?batch=${s.id}`}>{s.section}</Link></th><td>{s.students}</td>
                <td>{s.taken ? <span className="yes">Taken</span> : s.students ? <em className="mark">Not taken</em> : 'No students'}</td>
                {s.taken ? <><td className="yes">{s.present}</td><td className={s.absent ? 'no' : ''}>{s.absent}</td><td>{share(s.present, s.present + s.absent)}</td><td>{share(s.absent, s.present + s.absent)}</td></> : <><td /><td /><td /><td /></>}</tr>
            ))}</tbody>
            <tfoot><tr><th scope="row">All sections</th><td>{add('students')}</td><td>{data.sections.length - waiting} of {data.sections.length} done</td><td>{present}</td><td>{absent}</td><td>{share(present, present + absent)}</td><td>{share(absent, present + absent)}</td></tr></tfoot>
          </table></div>
        ) : <div className="empty"><p>No sections on this day.</p></div>}
        <p className="hint after">Select a section to open its register. Percentages count only sections that have taken attendance.</p>
      </>}
    </Page>
  )
}
