import { useState } from 'react'
import { Link, useSearchParams } from 'react-router'
import { api, day, monthName, moment, phoneText, today, WEEKDAYS } from '../api'
import { MODES, rupees } from '../money'
import { Confirm, Facts, Form, Page, PageIcon, Problem, Register, Tabs, TemporaryPassword, Text, useLoad, useMe, useSave, useToast } from '../ui'
import { MARKS, MonthPicker } from './Attendance'
import { Chat } from './Diary'
import { ChargeList, Sums } from './StudentFees'
import { Details } from './StudentForm'
import { Week } from './Timetable'

export function useChild() {
  const { me } = useMe()
  const [params, setParams] = useSearchParams()
  const asked = params.get('child')
  const child = me.children.find((c) => c.id === asked) ?? me.children[0]!
  const picker = asked && asked !== child.id ? <p className="notice">The child in that link is no longer at this school. You see {child.name} instead.</p> : me.children.length > 1 && <Tabs label="Child" value={child.id} onChange={(id) => setParams({ child: id })} options={me.children.map((c) => ({ value: c.id, label: c.name }))} />
  return { child, picker }
}

export function ParentHome() {
  const { me } = useMe()
  const alerts = useLoad<any[]>('/notifications')
  const uses = (m: string) => me.school!.modules.includes(m)
  return (
    <Page title={me.isStudent ? 'My page' : me.children.length > 1 ? 'My children' : 'My child'} note={me.school!.name}>
      {me.children.map((c) => (
        <section key={c.id} className="child">
          <h2>{c.name}</h2><p>{c.section ?? 'No section yet'}</p>
          <p className="actions">
            {uses('attendance') && <Link className="button" to={`/my/attendance?child=${c.id}`}><PageIcon path="/my/attendance" />{me.isStudent ? 'Attendance' : 'Attendance and leave'}</Link>}
            {uses('diary') && <Link className="button" to={`/my/diary?child=${c.id}`}><PageIcon path="/my/diary" />Diary</Link>}
            {uses('tests') && <Link className="button" to={`/my/tests?child=${c.id}`}><PageIcon path="/my/tests" />Tests</Link>}
            {uses('exams') && me.isStudent && <Link className="button" to={`/my/reports?child=${c.id}`}><PageIcon path="/my/reports" />Report cards</Link>}
            {uses('fees') && !me.isStudent && <Link className="button" to={`/my/fees?child=${c.id}`}><PageIcon path="/my/fees" />Fees</Link>}
            {uses('transport') && <Link className="button" to={`/my/bus?child=${c.id}`}><PageIcon path="/my/bus" />Bus</Link>}
            {uses('timetable') && <Link className="button" to={`/my/timetable?child=${c.id}`}><PageIcon path="/my/timetable" />Timetable</Link>}
          </p>
        </section>
      ))}
      <section><h2>Latest from school</h2>
        <ul className="history">{alerts.data?.slice(0, 5).map((n) => <li key={n.id}><Link to={n.link}>{n.body}</Link><small>{moment(n.created_at)}</small></li>)}</ul>
        {alerts.data && !alerts.data.length && <p className="faint">Nothing new.</p>}
        <Problem error={alerts.error} />
      </section>
      {me.school!.phone && <p className="hint after">School office: <a href={`tel:${me.school!.phone}`}>{phoneText(me.school!.phone)}</a></p>}
    </Page>
  )
}

export function ChildAttendance() {
  const { me } = useMe()
  const { child, picker } = useChild()
  const [month, setMonth] = useState(today().slice(0, 7))
  const { data, error, reload } = useLoad(`/my/${child.id}/attendance?month=${month}`)
  const count = (m: string) => Object.values(data?.marks ?? {}).filter((x) => x === m).length
  return (
    <Page title={me.isStudent ? 'Attendance' : 'Attendance and leave'} note={child.name}>
      {picker}
      <MonthPicker month={month} onChange={setMonth} />
      <Problem error={error} />
      {data && <>
        <ul className="counts"><li><b>{count('present')}</b> present</li><li><b>{count('half')}</b> half days</li><li><b>{count('absent')}</b> absent</li></ul>
        <ol className="calendar" aria-label={monthName(month)}>
          {['M', 'T', 'W', 'T', 'F', 'S', 'S'].map((d, i) => <li key={i} className="head" aria-hidden>{d}</li>)}
          {data.days.map((d: string, i: number) => {
            const m = MARKS[data.marks[d]]
            return <li key={d} style={i ? undefined : { gridColumnStart: ((new Date(d).getUTCDay() + 6) % 7) + 1 }} className={`${data.marks[d] ?? (data.off[d] ? 'off' : '')}${d === data.today ? ' now' : ''}`} title={m?.[1] ?? data.off[d]}>
              <span>{Number(d.slice(8))}</span><small>{m?.[1] ?? (data.off[d] === 'Weekly off' ? '' : data.off[d])}</small></li>
          })}
        </ol>
        {!me.isStudent && <Leave key={child.id} child={child.id} list={data.leave} reload={reload} />}
      </>}
    </Page>
  )
}

function Leave({ child, list, reload }: { child: string; list: any[]; reload: () => Promise<void> }) {
  const [v, set] = useState({ from: today(), to: '', reason: '' })
  const s = useSave()
  const c = useSave()
  const toast = useToast()
  return (
    <section className="narrow"><h2>Tell the school about leave</h2>
      <Form busy={s.busy} error={s.error} save="Send leave notice" onSubmit={() => s.run(async () => { await api('POST', `/my/${child}/leave`, { ...v, to: v.to || v.from }); toast('The class teacher has been told'); set({ from: today(), to: '', reason: '' }); await reload() })}>
        <div className="pair">
          <Text label="First day" type="date" min={today()} value={v.from} error={s.fields.from} onChange={(from) => set({ ...v, from })} />
          <Text label="Last day" type="date" min={v.from} value={v.to} error={s.fields.to} help="Leave empty for one day." onChange={(to) => set({ ...v, to })} />
        </div>
        <Text label="Reason" value={v.reason} error={s.fields.reason} onChange={(reason) => set({ ...v, reason })} />
      </Form>
      {list.length > 0 && <h3>Leave you sent</h3>}
      <Problem error={c.error} />
      <ul className="history">{list.map((l) => (
        <li key={l.id}><b>{day(l.from_date)}{l.to_date !== l.from_date && ` to ${day(l.to_date)}`}</b><small>{l.reason}</small>
          {l.open && <button className="quiet" disabled={c.busy} onClick={() => c.run(async () => { await api('POST', `/my/${child}/leave/${l.id}/cancel`); toast('Leave cancelled'); await reload() })}>Cancel this leave</button>}</li>
      ))}</ul>
    </section>
  )
}

export function ChildDiary() {
  const { me } = useMe()
  const { child, picker } = useChild()
  return <Page title="Diary" note={child.name}>{picker}<Chat key={child.id} title={me.school!.name} note={me.isStudent ? 'Your teachers and your parent can read what you write' : 'The class teacher and the school office can read what you write. The class teacher may show a message to your child’s other teachers'} mine={me.isStudent ? 'student' : 'parent'} closed={me.isStudent && !me.school!.studentsWrite} path={`/my/${child.id}/diary`} placeholder="Write to the class teacher" button="Send to school" send={(body) => api('POST', `/my/${child.id}/diary`, { body })} /></Page>
}

export function ChildTimetable() {
  const { child, picker } = useChild()
  const { data, error } = useLoad(`/my/${child.id}/timetable`)
  const now = new Date(today()).getUTCDay()
  const [picked, setPicked] = useState<number>()
  const d = picked ?? (data?.weekdays.includes(now) ? now : data?.weekdays[0])
  return (
    <Page title="Timetable" note={data?.section ?? child.name}>
      {picker}<Problem error={error} />
      {data && !data.slots.length && <div className="empty"><p>The school has not made this timetable yet.</p></div>}
      {data && data.slots.length > 0 && <>
        <div className="wide-only"><Week {...data} show="teacher" /></div>
        <div className="phone-only">
          <Tabs label="Day" value={d!} onChange={setPicked} options={data.weekdays.map((x: number) => ({ value: x, label: WEEKDAYS[x]!.slice(0, 3) }))} />
          <ul className="history">{data.periods.map((p: any) => { const s = data.slots.find((x: any) => x.weekday === d && x.period_id === p.id); return <li key={p.id} className="lesson"><small>{p.starts_at}</small><span><b>{s?.subject ?? (p.is_break ? p.name : 'Free')}</b>{s?.teacher && <small>{s.teacher}</small>}</span></li> })}</ul>
        </div>
      </>}
    </Page>
  )
}

export function ChildFees() {
  const { child, picker } = useChild()
  const { data: a, error } = useLoad(`/my/${child.id}/fees`)
  const next = a?.charges.find((c: any) => c.due_paise > 0)
  return (
    <Page title="Fees and receipts" note={child.name}>
      {picker}<Problem error={error} />
      {a && <>
        <Sums charges={a.charges} due={a.due} overdue={a.overdue} />
        {next && a.overdue === 0 && <p className="after">Next: <b>{rupees(next.due_paise)}</b> by {day(next.due_on)}</p>}
        <section><h2>Receipts</h2>{a.payments.length ? <ul className="history">{a.payments.map((p: any) => (
          <li key={p.id}><Link to={`/my/receipts/${p.id}?child=${child.id}`}>Receipt {p.receipt_no}</Link>: {p.reversed_on ? <s>{rupees(p.amount_paise)}</s> : <b>{rupees(p.amount_paise)}</b>}<small>{day(p.paid_on)}, {MODES[p.mode]}{p.reversed_on && `. Cancelled: ${p.reverse_reason}`}</small></li>
        ))}</ul> : <p className="faint">No payments yet.</p>}</section>
        <section><h2>Fees</h2><ChargeList charges={a.charges} now={a.today} /></section>
        {a.reductions.length > 0 && <section><h2>Taken off</h2><ul className="history">{a.reductions.map((r: any) => <li key={r.id}><b>{rupees(r.amount_paise)}</b> on {r.name}, due {day(r.due_on)}<small>{r.reason}</small></li>)}</ul></section>}
      </>}
    </Page>
  )
}

export function ChildHolidays() {
  const { data, error } = useLoad<any[]>('/my/holidays')
  const now = today()
  return (
    <Page title="Holidays">
      <Register rows={data?.filter((h) => h.to_date >= now).toReversed()} error={error} empty={<p>No holidays are coming up yet.</p>}>
        {(h) => <><b>{h.reason}</b><span>{day(h.from_date)}{h.days > 1 && ` to ${day(h.to_date)}`}</span></>}
      </Register>
    </Page>
  )
}

/** For parents: their child's own login. The school makes it, and a parent can give a new password. */
export function ChildLogin() {
  const { child, picker } = useChild()
  const { data, error, reload } = useLoad<{ login: { name: string; hasLoggedIn: boolean } | null }>(`/my/${child.id}/login`)
  const [asking, setAsking] = useState(false)
  const [made, setMade] = useState<{ login: string; password: string }>()
  return (
    <Page title="Student login" note={child.name}>
      {picker}<Problem error={error} />
      {data && !data.login && <div className="empty"><p>{child.name} has no login of their own. If you want one, ask the class teacher or the school office.</p></div>}
      {data?.login && <section>
        <Facts rows={[['Login name', data.login.name], ['Used', data.login.hasLoggedIn ? 'Yes' : 'Not yet']]} />
        <p className="after">With it, your child sees their timetable, attendance, diary, tests, report cards and bus. They do not see fees, leave notices or what you and the school write to each other.</p>
        <p className="after"><button className="main" onClick={() => setAsking(true)}>Reset password</button></p>
      </section>}
      {asking && <Confirm title={`Reset the password of ${child.name}?`} action="Reset password" danger={false} onClose={() => setAsking(false)} onYes={async () => { setMade(await api('POST', `/my/${child.id}/login`)); setAsking(false) }}>They are logged out everywhere and get a temporary password.</Confirm>}
      {made && <TemporaryPassword name={child.name} login={made.login} password={made.password} onClose={() => { setMade(undefined); void reload() }} />}
    </Page>
  )
}

export function ChildDetails() {
  const { child, picker } = useChild()
  const { data, error, reload } = useLoad(`/my/${child.id}/details`)
  return (
    <Page title="Admission details" note={child.name}>
      {picker}<Problem error={error} />
      {data && <>
        <section><h2>What the school has</h2>
          <Facts rows={[['Name', data.name], ['Section', data.section], ['Admission number', data.admissionNo], ['Joined', day(data.joinedOn)], ['Phone', phoneText(data.phone)], ...(data.email ? [['Email', data.email] as [string, string]] : []), ...(data.address ? [['Address', data.address] as [string, string]] : []), ...data.known.map((f: any) => [f.label, f.value])]} />
          <p className="hint after">To correct any of these, ask the school office.</p></section>
        {data.missing.length > 0 && <Missing key={child.id} child={child.id} data={data} reload={reload} />}
      </>}
    </Page>
  )
}

function Missing({ child, data, reload }: { child: string; data: any; reload: () => Promise<void> }) {
  const [v, set] = useState<Record<string, string>>(data.pending ?? {})
  const s = useSave()
  const toast = useToast()
  return (
    <section className="narrow wide"><h2>Fill in what is missing</h2>
      <p>{data.pending ? 'You sent these, and the school is checking them. You can still change them.' : 'The school checks what you send before saving it.'}{data.waiting.length > 0 && ` Also sent, and not shown again: ${data.waiting.join(', ')}.`}</p>
      <Form busy={s.busy} error={s.error} save={data.pending ? 'Send again' : 'Send to school'} onSubmit={() => s.run(async () => { await api('POST', `/my/${child}/details`, { values: v }); toast('Sent to the school'); await reload() })}>
        <Details fields={data.missing} values={v} errors={s.fields} onChange={(k, x) => set((old) => ({ ...old, [k]: x }))} />
      </Form>
    </section>
  )
}
