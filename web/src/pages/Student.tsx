import { QrCode } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router'
import { renderSVG } from 'uqr'
import { api, type ApiError, day, moment, phoneText, today } from '../api'
import { rupees } from '../money'
import { AskOwner, Confirm, DeleteForGood, Dialog, Facts, Form, Panel, Problem, Select, Side, TemporaryPassword, Text, useLoad, useMe, useSave, useToast } from '../ui'
import { Conversation, DiaryRow, useDiary } from './Diary'
import { FeeAccount } from './StudentFees'
import { type FormField, StudentForm } from './StudentForm'
import { useSections } from './Students'

const canAll = (level: string) => ['view', 'edit'].includes(level)
type Open = 'ask' | 'login' | 'stop' | 'section' | 'exit' | 'change-exit' | 'return' | 'reset' | 'link' | 'delete'

/** One student, beside the list. Each part opens and closes. */
export function Student({ id }: { id: string }) {
  const { data: s, error, reload } = useLoad(`/students/${id}`)
  const form = useLoad<FormField[]>('/students/form')
  const { me } = useMe()
  const [editing, setEditing] = useState(false)
  const [open, setOpen] = useState<Open>()
  const [password, setPassword] = useState<{ name: string; phone: string; password: string } | null>(null)
  const [own, setOwn] = useState<{ name: string; login: string; password: string }>()
  const [diary, setDiary] = useDiary()
  const save = useSave()
  const toast = useToast()
  const go = useNavigate()
  useEffect(() => { if (s) document.title = s.name }, [s])
  if (s?.limited && !(diary && me.access.diary !== 'none'))
    return (
      <>
        <header className="who"><h2>{s.name}</h2><p>Admission number {s.admission_no}. {s.section}, {s.year}.</p></header>
        <p className="notice">You teach a subject in this section. The phone number, address and admission details are shown only to the class teacher and the office.</p>
        <Panel title="Section" note={s.section} start><Facts rows={s.history.map((h: any) => [`${h.section}, ${h.year}`, `${day(h.from_date)} to ${h.to_date ? day(h.to_date) : 'now'}`])} /></Panel>
        {me.access.diary !== 'none' && <DiaryRow note="Write to the parent or the student" onOpen={() => setDiary(true)} />}
      </>
    )
  if (!s || !form.data) return <><Problem error={error ?? form.error} />{!error && !form.error && <p className="wait">Loading…</p>}</>
  const can = me.access.students === 'edit'
  const close = () => { setOpen(undefined); void reload() }
  const start = { firstName: s.first_name, lastName: s.last_name, admissionNo: s.admission_no, joinedOn: s.joined_on, phone: phoneText(s.phone), email: s.email, address: s.address, ...s.details }

  if (editing)
    return (
      <>
        <h2>Change {s.name}</h2>
        <div className="after">
          <StudentForm fields={form.data} start={start} busy={save.busy} error={save.error} save="Save changes" extra={<button type="button" onClick={() => setEditing(false)}>Cancel</button>}
            onSave={(body) => save.run(async () => {
              const r = await api('PUT', `/students/${s.id}`, body)
              toast('Changes saved')
              await reload()
              setEditing(false)
              setPassword(r.password)
              window.scrollTo(0, 0)
            })} />
        </div>
      </>
    )
  if (diary && !s.exited_on && me.access.diary !== 'none') return <Conversation student={s.id} title={s.name} note="Private: only this family, the class teacher and the office can read it" onBack={() => setDiary(false)} />
  const groups = [...new Set(form.data.map((f) => f.group))]
  const here = !s.exited_on
  const teaches = s.class_teacher_id === me.staffId
  return (
    <>
      <header className="who"><h2>{s.name}</h2><p>Admission number {s.admission_no}. {!here ? 'Past student.' : s.section ? `${s.section}, ${s.year}.` : 'No section yet.'}</p></header>
      {!here && <p className="notice exited"><b>{s.name} left the school on {day(s.exited_on)}.</b> {s.tc_no ? <>TC number <b>{s.tc_no}</b>.</> : 'No TC number was entered.'}{s.exit_reason && ` Reason: ${s.exit_reason}.`}</p>}
      {s.pending && <Review s={s} onDone={reload} />}
      <Panel title="Student profile" start>
        <Facts rows={[['First name', s.first_name], ['Last name', s.last_name], ['Parent’s phone', phoneText(s.phone)], ['Email', s.email], ['Address', s.address]]} />
        <p className="actions after">{can && <button className="main" onClick={() => setEditing(true)}>Edit details</button>}{(canAll(me.access.exams) || (me.access.exams === 'own' && teaches)) && <Link className="button" to={`/students/${s.id}/reports`}>Report cards</Link>}</p>
      </Panel>
      <Panel title="Admission details">
        <Facts rows={[['Admission number', s.admission_no], ['Joining date', day(s.joined_on)]]} />
        {groups.map((g) => <div key={g}><h4>{g}</h4><Facts rows={form.data!.filter((f) => f.group === g).map((f) => [f.label, f.date && s.details[f.key] ? day(s.details[f.key]) : s.details[f.key]])} /></div>)}
        {can && <p className="actions after"><button onClick={() => setEditing(true)}>Edit details</button></p>}
      </Panel>
      {!here && <Panel title="Exit details" note={day(s.exited_on)}>
        <Facts rows={[['Last day', day(s.exited_on)], ['TC number', s.tc_no], ['Reason', s.exit_reason]]} />
        {can && <p className="actions after"><button onClick={() => setOpen('change-exit')}>Edit exit details</button><button onClick={() => setOpen('return')}>Bring back</button></p>}
      </Panel>}
      {can && <Panel title="Self-update QR code" note="For the student or parent">
        <p>Show the QR code to the student or parent, or send them the link. They fill in only what is empty, and you check it before it is saved. It works for 48 hours, without a login.</p>
        <p className="after"><button className="main" onClick={() => setOpen('link')}><QrCode />Make QR code</button></p>
      </Panel>}
      <Panel title={here ? 'Section' : 'Sections they were in'} note={here ? (s.section ?? 'None yet') : undefined}>
        {s.history.length ? <Facts rows={s.history.map((h: any) => [`${h.section}, ${h.year}`, h.from_date > today() ? `From ${day(h.from_date)}` : `${day(h.from_date)} to ${h.to_date ? day(h.to_date) : 'now'}`])} /> : <p className="faint">No section yet.</p>}
        {here && s.next && <p>Moves to <b>{s.next.section}</b> on {day(s.next.from)}.</p>}
        {can && here && <p className="after"><button onClick={() => setOpen('section')}>{s.section ? 'Change section' : 'Choose section'}</button></p>}
      </Panel>
      {here && <Panel title="Parent login" note={!s.parent ? 'No phone number' : s.parent.hasLoggedIn ? 'In use' : 'Not used yet'}>
        <p>{s.parent ? <>The parent logs in with <b>{phoneText(s.parent.phone)}</b>{s.parent.hasLoggedIn ? '.' : ' and the temporary password you gave them.'}</> : 'Add a phone number to create the login.'}</p>
        {can && s.parent && <p className="after"><button onClick={() => setOpen('reset')}>Reset parent’s password</button></p>}
      </Panel>}
      {here && <Panel title="Student login" note={!s.login ? 'No login' : s.login.hasLoggedIn ? 'In use' : 'Not used yet'}>
        <p>{s.login ? <>The student logs in with <b>{s.login.name}</b>{s.login.hasLoggedIn ? '. The parent can reset the password too.' : ' and the temporary password you gave them.'}</> : 'With their own login, a student sees their timetable, attendance, diary, tests, report cards and bus, but not the fees. Small children can use the parent’s login instead.'}</p>
        {(can || (me.owns.includes('students') && teaches)) && <p className="actions after">{s.login ? <><button onClick={() => setOpen('login')}>Reset student’s password</button><button className="quiet" onClick={() => setOpen('stop')}>Turn off login</button></> : <button className="main" onClick={() => setOpen('login')}>Create student login</button>}</p>}
      </Panel>}
      {me.access.fees !== 'none' && <Panel title="Fees and payments"><FeeAccount id={s.id} /></Panel>}
      {here && me.access.diary !== 'none' && <DiaryRow note="Private: only this family and the school" onOpen={() => setDiary(true)} />}
      {here && can && <Panel title="Exit student">
        <p>Use this when {s.first_name} leaves the school. Records stay in Alumni, and the logins of the parent and the student stop working for them.</p>
        <p className="after"><button onClick={() => setOpen('exit')}>Record exit</button></p>
      </Panel>}
      {me.isPlatformOwner && <Panel title="Delete student" note="Only the platform owner sees this">
        <p>For a student who was added by mistake, or whose records must be removed. For someone who leaves, record an exit instead.</p>
        <p className="after"><button onClick={() => setOpen('delete')}>Delete student</button></p>
      </Panel>}

      {open === 'delete' && <DeleteForGood name={s.name} what="student" onClose={() => setOpen(undefined)} onYes={async () => { await api('DELETE', `/platform/students/${s.id}`); toast('Student deleted'); go(here ? '/students' : '/alumni') }}>Their details, attendance, marks, report cards, fees, messages and login are removed. The parent’s login goes too, unless they have another child here. This cannot be undone.</DeleteForGood>}
      {open === 'section' && <ChangeSection s={s} onClose={() => setOpen(undefined)} onDone={() => { toast('Section saved'); close() }} />}
      {open === 'exit' && <Exit s={s} onClose={() => setOpen(undefined)} onDone={() => { toast(`${s.name} is now in Alumni`); go(`/alumni/${s.id}`) }} />}
      {open === 'change-exit' && <Exit s={s} onClose={() => setOpen(undefined)} onDone={() => { toast('Exit details saved'); close() }} />}
      {open === 'return' && <Confirm title={`Bring ${s.name} back?`} action="Bring back" danger={false} onClose={() => setOpen(undefined)} onYes={async () => { const { password } = await api('POST', `/students/${s.id}/return`); toast('Choose a section for them next'); setPassword(password); close() }}>Use this when an exit was recorded by mistake or they rejoin. The exit details are cleared, but stay in the audit log.</Confirm>}
      {open === 'reset' && <Confirm title="Reset parent’s password?" action="Reset password" danger={false} onClose={() => setOpen(undefined)} onYes={async () => { try { setPassword(await api('POST', `/students/${s.id}/reset-password`)); setOpen(undefined) } catch (e) { if ((e as ApiError).code !== 'NEEDS_APPROVAL') throw e; setOpen('ask') } }}>They are logged out everywhere and get a temporary password.</Confirm>}
      {open === 'ask' && <AskOwner path={`/students/${s.id}`} onClose={() => setOpen(undefined)} />}
      {open === 'login' && <Confirm title={s.login ? 'Reset student’s password?' : `Create a login for ${s.name}?`} action={s.login ? 'Reset password' : 'Create login'} danger={false} onClose={() => setOpen(undefined)} onYes={async () => { setOwn(await api('POST', `/students/${s.id}/login`)); setOpen(undefined) }}>{s.login ? 'They are logged out everywhere and get a temporary password.' : 'They get a login name and a temporary password, and choose their own password when they first log in.'}</Confirm>}
      {open === 'stop' && <Confirm title={`Turn off the login of ${s.name}?`} action="Turn off login" onClose={() => setOpen(undefined)} onYes={async () => { await api('DELETE', `/students/${s.id}/login`); toast('Login turned off'); close() }}>They are logged out at once. Their messages and test answers stay. You can create the login again at any time.</Confirm>}
      {own && <TemporaryPassword name={own.name} login={own.login} password={own.password} onClose={() => { setOwn(undefined); void reload() }} />}
      {open === 'link' && <AskParent s={s} onClose={() => setOpen(undefined)} />}
      {password && <TemporaryPassword name={`${password.name}’s parent`} login={phoneText(password.phone)} password={password.password} onClose={() => { setPassword(null); void reload() }} />}
    </>
  )
}

function Review({ s, onDone }: { s: any; onDone: () => Promise<void> }) {
  const save = useSave()
  const toast = useToast()
  const answer = (accept: boolean) => save.run(async () => { await api('POST', `/students/${s.id}/review`, { accept }); toast(accept ? 'Details added' : 'Details rejected'); await onDone() })
  return (
    <section className="review"><h2>Details to review</h2>
      <p>Sent {s.pending.byLogin ? 'by the parent after logging in' : 'through the link you shared'}, {moment(s.pending.submitted_at)}. Nothing changes until you accept.</p>
      <Facts rows={s.pending.changes.map((c: any) => [c.label, c.from && c.from !== c.to ? <>{c.to} <small>(now: {c.from})</small></> : c.to])} />
      {s.pending.hidden && <p className="hint">Some details are private, so the head must review these.</p>}
      <Problem error={save.error} />
      {!s.pending.hidden && <p className="actions after"><button className="main" disabled={save.busy} onClick={() => answer(true)}>Accept</button><button disabled={save.busy} onClick={() => answer(false)}>Reject</button></p>}
    </section>
  )
}

/** `s` needs only who they are and where they are now. */
export function ChangeSection({ s, onClose, onDone }: { s: any; onClose: () => void; onDone: () => void }) {
  const [v, set] = useState({ batchId: '', from: s.section ? today() : s.joined_on })
  const sections = useSections('students', true).filter((b) => b.id !== (s.next?.batchId ?? s.batch_id))
  const save = useSave()
  const [less, setLess] = useState<{ name: string; charged: number; full: number }[]>()
  if (less)
    return (
      <Dialog title="Section saved. Check the fees" onClose={onDone}>
        <p>{s.name ?? 'This student'} is charged less than the full yearly fee of the new section:</p>
        <Facts rows={less.map((f) => [f.name, `${rupees(f.charged)} of ${rupees(f.full)}`])} />
        <p className="hint after">What was due or paid in the earlier section keeps its price. To charge the difference, add a fee for chosen students under Fee structures, and choose it for this student.</p>
        <footer><button className="main" onClick={onDone}>Done</button></footer>
      </Dialog>
    )
  return (
    <Dialog title={s.section ? 'Change section' : 'Choose section'} onClose={onClose}>
      <Form busy={save.busy} error={save.error} save="Save section" onSubmit={() => save.run(async () => { const { differences } = await api('POST', `/students/${s.id}/section`, v); if (differences.length) setLess(differences); else onDone() })}>
        <Select label="Section" blank="Choose a section" value={v.batchId} error={save.fields.batchId} onChange={(batchId) => set({ ...v, batchId })} options={sections.map((b) => ({ value: b.id, label: `${b.standard} ${b.name}${b.status === 'future' ? `, ${b.year}` : ''}` }))} />
        <Text label="First day there" type="date" value={v.from} error={save.fields.from} help={s.section ? `Attendance before this day stays with ${s.section}. Electives must be chosen again, unless they were in the new section before.` : undefined} onChange={(from) => set({ ...v, from })} />
      </Form>
    </Dialog>
  )
}

/** Records an exit, or corrects one. */
function Exit({ s, onClose, onDone }: { s: any; onClose: () => void; onDone: () => void }) {
  const old = !!s.exited_on
  const [v, set] = useState({ on: s.exited_on ?? today(), tcNo: s.tc_no, reason: s.exit_reason })
  const save = useSave()
  return (
    <Side title={old ? 'Edit exit details' : `${s.name} is leaving`} onClose={onClose}>
      <Form busy={save.busy} error={save.error} save={old ? 'Save exit details' : 'Record exit'} onSubmit={() => save.run(async () => { await api(old ? 'PUT' : 'POST', `/students/${s.id}/exit`, v); onDone() })}>
        <div className="pair">
          <Text label="Last day" type="date" disabled={old && s.history.length > 0} help={old && s.history.length ? 'To change this day, bring the student back and record the exit again.' : undefined} max={today()} value={v.on} error={save.fields.on} onChange={(on) => set({ ...v, on })} />
          <Text label="TC number" value={v.tcNo} error={save.fields.tcNo} onChange={(tcNo) => set({ ...v, tcNo })} />
        </div>
        <Text label="Reason" value={v.reason} error={save.fields.reason} onChange={(reason) => set({ ...v, reason })} />
      </Form>
    </Side>
  )
}

function AskParent({ s, onClose }: { s: any; onClose: () => void }) {
  const [url, setUrl] = useState('')
  const save = useSave()
  const toast = useToast()
  return (
    <Dialog title="Self-update QR code" onClose={onClose}>
      {url ? <>
        <p>Let the student or parent scan this, or send them the link. It works once, for 48 hours.</p>
        <div className="qr" role="img" aria-label="QR code with the link" dangerouslySetInnerHTML={{ __html: renderSVG(url) }} />
        <p className="link">{url}</p>
        <footer><button className="main" onClick={() => navigator.clipboard.writeText(url).then(() => toast('Link copied'), () => toast('Could not copy. Select the link instead.'))}>Copy link</button></footer>
      </> : <>
        <p>Makes a QR code and a link where the student or parent fills in the empty fields. They see only {s.first_name}’s first name and the school’s name, never the details you already have. You check what they send before it is saved.</p>
        <p className="hint">Anyone with the link can use it, so send it only to the parent. A new link stops the old one.</p>
        <Problem error={save.error} />
        <footer><button className="main" disabled={save.busy} onClick={() => save.run(async () => setUrl(location.origin + (await api('POST', `/students/${s.id}/link`)).path))}>Make QR code</button></footer>
      </>}
    </Dialog>
  )
}
