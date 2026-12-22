import { useState } from 'react'
import { useNavigate } from 'react-router'
import { day, today } from '../api'
import { Page, Register, useLoad } from '../ui'

export function AttendanceSummary() {
  const [date, setDate] = useState(today())
  const { data, error } = useLoad(`/attendance/summary?date=${date}`)
  const go = useNavigate()
  const add = (k: string) => data?.sections.reduce((n: number, s: any) => n + s[k], 0) ?? 0
  const [present, absent] = [add('present'), add('absent')]
  const waiting = data?.sections.filter((s: any) => !s.taken && s.students).length
  return (
    <Page title="Attendance summary" note={day(date)}>
      <div className="filters"><input type="date" aria-label="Day" max={today()} value={date} onChange={(e) => e.target.value && setDate(e.target.value)} /></div>
      {data?.off && <p className="notice">No school on this day: {data.off.toLowerCase()}.</p>}
      {data && !data.off && (
        <ul className="counts"><li><b>{present}</b> present</li><li><b>{absent}</b> absent</li>
          {present + absent > 0 && <li><b>{Math.round((present / (present + absent)) * 100)}%</b> attendance</li>}
          <li><b>{waiting}</b> {waiting === 1 ? 'section' : 'sections'} not taken</li></ul>
      )}
      {!data?.off && <Register rows={data?.sections} error={error} empty={<p>No sections on this day.</p>} onOpen={(s: any) => go(`/attendance?batch=${s.id}`)}>
        {(s: any) => <><b>{s.section}</b><span>{s.students} {s.students === 1 ? 'student' : 'students'}</span>
          <span>{s.taken ? `${s.present} present` : s.students ? <em className="mark">Not taken</em> : ''}</span><span>{s.taken > 0 && `${s.absent} absent`}</span></>}
      </Register>}
    </Page>
  )
}
