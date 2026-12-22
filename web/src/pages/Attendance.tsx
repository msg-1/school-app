import { ChevronLeft, ChevronRight } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { useSearchParams } from 'react-router'
import { addDays, api, monthName, shortDay, today } from '../api'
import { Dialog, Page, Problem, Tabs, useLoad, useSave, useToast } from '../ui'

export const MARKS: Record<string, [string, string]> = { present: ['P', 'Present'], half: ['½', 'Half day'], absent: ['A', 'Absent'] }

export function MonthPicker({ month, onChange }: { month: string; onChange: (m: string) => void }) {
  const move = (n: number) => { const [y, m] = month.split('-').map(Number) as [number, number]; onChange(new Date(Date.UTC(y, m - 1 + n, 1)).toISOString().slice(0, 7)) }
  return (
    <div className="month">
      <button className="icon" aria-label="Month before" onClick={() => move(-1)}><ChevronLeft /></button>
      <b aria-live="polite">{monthName(month)}</b>
      <button className="icon" aria-label="Month after" disabled={month >= today().slice(0, 7)} onClick={() => move(1)}><ChevronRight /></button>
    </div>
  )
}

export function Attendance() {
  const [params, setParams] = useSearchParams()
  const sections = useLoad<any[]>('/attendance/sections')
  const batch = params.get('batch') ?? sections.data?.[0]?.id
  const [month, setMonth] = useState(today().slice(0, 7))
  const [taking, setTaking] = useState<string>()
  const { data: r, error, reload } = useLoad(batch ? `/attendance/${batch}?month=${month}` : null)
  // On a small screen the register is wider than the page, so it opens at today.
  const sheet = useRef<HTMLDivElement>(null)
  useEffect(() => { const [box, now] = [sheet.current, sheet.current?.querySelector<HTMLElement>('th.now')]; if (box && now) box.scrollLeft = now.offsetLeft + now.offsetWidth * 2 - box.clientWidth }, [r])
  const open = (d: string) => r.canTake && !r.off[d] && d <= r.today && d >= r.yearFrom && d <= r.yearTo && (r.lateDays === null || d >= addDays(r.today, -r.lateDays))
  const taken = new Set(r?.sessions.map((s: any) => s.date))
  const missed = r?.days.filter((d: string) => d < r.today && d >= r.yearFrom && !r.off[d] && !taken.has(d)).length
  return (
    <Page title="Attendance" note="Pick a day to take or correct it."
      action={r && open(r.today) && <button className="main" onClick={() => setTaking(r.today)}>{taken.has(r.today) ? 'Correct today' : 'Take today’s attendance'}</button>}>
      <Problem error={sections.error ?? error} />
      {sections.data && !sections.data.length && <div className="empty"><p>You have no sections this year.</p></div>}
      {!!sections.data?.length && (
        <div className="filters">
          <select aria-label="Section" value={batch} onChange={(e) => setParams({ batch: e.target.value }, { replace: true })}>{sections.data.map((b) => <option key={b.id} value={b.id}>{b.section}</option>)}</select>
          <MonthPicker month={month} onChange={setMonth} />
        </div>
      )}
      {r && r.off[r.today] && r.days.includes(r.today) && <p className="notice">No attendance today: {r.off[r.today].toLowerCase()}.</p>}
      {r && (r.students.length ? <>
        <div ref={sheet} className="scroll sheet" tabIndex={0} role="region" aria-label={`Register of ${r.section}, ${monthName(month)}`}>
          <table>
            <thead><tr><th scope="col">Student</th>
              {r.days.map((d: string) => (
                <th key={d} scope="col" className={r.off[d] ? 'off' : d === r.today ? 'now' : ''} title={r.off[d]}>
                  {open(d) ? <button aria-label={`Take attendance for ${shortDay(d)}`} onClick={() => setTaking(d)}><small>{shortDay(d).slice(0, 1)}</small>{Number(d.slice(8))}</button> : <span><small>{shortDay(d).slice(0, 1)}</small>{Number(d.slice(8))}</span>}
                </th>
              ))}<th scope="col">%</th></tr></thead>
            <tbody>{r.students.map((s: any) => (
              <tr key={s.id}><th scope="row">{s.name}</th>
                {r.days.map((d: string) => { const m = MARKS[s.marks[d]]; return <td key={d} className={r.off[d] ? 'off' : (s.marks[d] ?? '')}>{m && <abbr title={m[1]}>{m[0]}</abbr>}</td> })}
                <td className="percent">{s.percent === null ? '' : s.percent < r.low ? <em className="mark">{s.percent}</em> : s.percent}</td>
              </tr>
            ))}</tbody>
          </table>
        </div>
        <p className="hint after">P present, ½ half day, A absent. Shaded days are holidays and days off.{r.low > 0 && ` Highlighted students are below ${r.low}% this month.`}{missed > 0 && ` ${missed} past school ${missed === 1 ? 'day has' : 'days have'} no attendance.`}</p>
      </> : <div className="empty"><p>No students in this section in {monthName(month)}.</p></div>)}
      {taking && <RollCall batch={batch} date={taking} perDay={r.sessionsPerDay} onClose={() => setTaking(undefined)} onDone={() => { setTaking(undefined); void reload() }} />}
    </Page>
  )
}

function RollCall({ batch, date, perDay, onClose, onDone }: { batch: string; date: string; perDay: number; onClose: () => void; onDone: () => void }) {
  const [number, setNumber] = useState(1)
  const { data, error } = useLoad(`/attendance/${batch}/roll-call?date=${date}&number=${number}`)
  const [absent, setAbsent] = useState<string[]>([])
  useEffect(() => { if (data) setAbsent(data.students.filter((s: any) => !s.present).map((s: any) => s.id)) }, [data])
  const s = useSave()
  const toast = useToast()
  return (
    <Dialog title={`${data?.section ?? 'Attendance'}, ${shortDay(date)}`} onClose={onClose}>
      {perDay > 1 && <Tabs label="Session" value={number} onChange={setNumber} options={Array.from({ length: perDay }, (_, i) => ({ value: i + 1, label: `Session ${i + 1}` }))} />}
      <Problem error={error} />
      {!data && !error && <p className="wait">Loading…</p>}
      {data && <>
        <p>{data.saved ? `Already taken${data.saved.by ? ` by ${data.saved.by}` : ''}. Change it and save again.` : 'Everyone starts as present. Tap those who are absent.'}</p>
        <ul className="roll">
          {data.students.map((c: any) => {
            const away = absent.includes(c.id)
            return (
              <li key={c.id}><button aria-pressed={away} onClick={() => setAbsent(away ? absent.filter((x) => x !== c.id) : [...absent, c.id])}>
                <span>{c.name}{c.leave && <small>On leave: {c.leave}</small>}</span><b>{away ? 'Absent' : 'Present'}</b>
              </button></li>
            )
          })}
        </ul>
        <Problem error={s.error} />
        <footer className="stick"><span>{data.students.length - absent.length} present, {absent.length} absent</span>
          <button className="main" disabled={s.busy} onClick={() => s.run(async () => { await api('PUT', `/attendance/${batch}/roll-call`, { date, number, absent }); toast('Attendance saved'); onDone() })}>{s.busy ? 'Saving…' : 'Save attendance'}</button></footer>
        <p className="hint">Parents of absent students get an alert in their app, unless they sent a leave notice.</p>
      </>}
    </Dialog>
  )
}
