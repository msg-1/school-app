import { useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router'
import { renderSVG } from 'uqr'
import { api, day, moment, phoneText, today } from '../api'
import { Confirm, Dialog, Facts, Form, Page, Problem, Select, TemporaryPassword, Text, useLoad, useMe, useSave, useToast } from '../ui'
import { type FormField, StudentForm } from './StudentForm'
import { useSections } from './Students'

const canAll = (level: string) => ['view', 'edit'].includes(level)
type Open = 'section' | 'exit' | 'return' | 'reset' | 'link'

export function Student() {
  const { id } = useParams()
  const { data: s, error, reload } = useLoad(`/students/${id}`)
  const form = useLoad<FormField[]>('/students/form')
  const { me } = useMe()
  const [editing, setEditing] = useState(false)
  const [open, setOpen] = useState<Open>()
  const [password, setPassword] = useState<{ name: string; phone: string; password: string } | null>(null)
  const save = useSave()
  const toast = useToast()
  const go = useNavigate()
  if (!s || !form.data) return <Page title="Student"><Problem error={error ?? form.error} />{!error && !form.error && <p className="wait">Loading…</p>}</Page>
  const can = me.access.students === 'edit'
  const close = () => { setOpen(undefined); void reload() }
  const start = { firstName: s.first_name, lastName: s.last_name, admissionNo: s.admission_no, joinedOn: s.joined_on, phone: phoneText(s.phone), email: s.email, address: s.address, ...s.details }

  if (editing)
    return (
      <Page title={`Change ${s.name}`}>
        <div className="narrow wide">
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
      </Page>
    )
  const groups = [...new Set(form.data.map((f) => f.group))]
  return (
    <Page title={s.name} note={<>Admission number {s.admission_no}. {s.exited_on ? `Left on ${day(s.exited_on)}.` : s.section ? `${s.section}, ${s.year}.` : 'No section yet.'}</>}
      action={<div className="actions">{(canAll(me.access.exams) || (me.access.exams === 'own' && s.class_teacher_id === me.staffId)) && <Link className="button" to={`/students/${s.id}/reports`}>Report cards</Link>}{me.access.fees !== 'none' && <Link className="button" to={`/students/${s.id}/fees`}>Fees</Link>}{can && !s.exited_on && <><button onClick={() => setOpen('section')}>{s.section ? 'Change section' : 'Choose section'}</button><button className="main" onClick={() => setEditing(true)}>Change details</button></>}</div>}>
      {s.pending && <Review s={s} onDone={reload} />}
      {s.exited_on && (
        <section><h2>Leaving the school</h2>
          <Facts rows={[['Last day', day(s.exited_on)], ['TC number', s.tc_no], ['Reason', s.exit_reason]]} />
          {can && <p className="after"><button onClick={() => setOpen('return')}>Bring back</button></p>}
        </section>
      )}
      <section><h2>Contact</h2>
        <Facts rows={[['Parent’s phone', phoneText(s.phone)], ['Email', s.email], ['Address', s.address], ['Joined', day(s.joined_on)],
          ...(s.exited_on ? [] : [['Parent login', !s.parent ? 'Add a phone number to create it' : s.parent.hasLoggedIn ? 'In use' : 'Has not logged in yet'] as [string, string]])]} />
        {!s.exited_on && (
          <p className="actions after">
            {me.access.diary !== 'none' && <Link className="button" to={`/diary?student=${s.id}`}>Write to parent</Link>}
            {can && s.parent && <button onClick={() => setOpen('reset')}>Reset parent’s password</button>}
            {can && <button onClick={() => setOpen('link')}>Ask parent for missing details</button>}
          </p>
        )}
      </section>
      {groups.map((g) => <section key={g}><h2>{g}</h2><Facts rows={form.data!.filter((f) => f.group === g).map((f) => [f.label, f.date && s.details[f.key] ? day(s.details[f.key]) : s.details[f.key]])} /></section>)}
      <section><h2>Sections so far</h2>
        {s.history.length ? <Facts rows={s.history.map((h: any) => [`${h.section}, ${h.year}`, `${day(h.from_date)} to ${h.to_date ? day(h.to_date) : 'now'}`])} /> : <p className="faint">None yet.</p>}
      </section>
      {can && !s.exited_on && <section><h2>Leaving?</h2><p>Records stay in Alumni, and the parent’s login stops working for this student.</p><p className="after"><button onClick={() => setOpen('exit')}>Record exit</button></p></section>}

      {open === 'section' && <ChangeSection s={s} onClose={() => setOpen(undefined)} onDone={() => { toast('Section saved'); close() }} />}
      {open === 'exit' && <Exit s={s} onClose={() => setOpen(undefined)} onDone={() => { toast(`${s.name} is now in Alumni`); go('/alumni') }} />}
      {open === 'return' && <Confirm title={`Bring ${s.name} back?`} action="Bring back" danger={false} onClose={() => setOpen(undefined)} onYes={async () => { await api('POST', `/students/${s.id}/return`); toast('Choose a section for them next'); close() }}>Use this when an exit was recorded by mistake or they rejoin. The exit details are cleared, but stay in the audit log.</Confirm>}
      {open === 'reset' && <Confirm title="Reset parent’s password?" action="Reset password" danger={false} onClose={() => setOpen(undefined)} onYes={async () => { setPassword(await api('POST', `/students/${s.id}/reset-password`)); setOpen(undefined) }}>They are logged out everywhere and get a temporary password.</Confirm>}
      {open === 'link' && <AskParent s={s} onClose={() => setOpen(undefined)} />}
      {password && <TemporaryPassword name={`${password.name}’s parent`} login={phoneText(password.phone)} password={password.password} onClose={() => { setPassword(null); void reload() }} />}
    </Page>
  )
}

function Review({ s, onDone }: { s: any; onDone: () => Promise<void> }) {
  const save = useSave()
  const toast = useToast()
  const answer = (accept: boolean) => save.run(async () => { await api('POST', `/students/${s.id}/review`, { accept }); toast(accept ? 'Details added' : 'Details rejected'); await onDone() })
  return (
    <section className="review"><h2>Details to review</h2>
      <p>Sent {s.pending.byLogin ? 'by the parent after logging in' : 'through the link you shared'}, {moment(s.pending.submitted_at)}. Nothing changes until you accept.</p>
      <Facts rows={s.pending.changes.map((c: any) => [c.label, c.to])} />
      {s.pending.hidden && <p className="hint">Some details are private, so an admin must review these.</p>}
      <Problem error={save.error} />
      {!s.pending.hidden && <p className="actions after"><button className="main" disabled={save.busy} onClick={() => answer(true)}>Accept</button><button disabled={save.busy} onClick={() => answer(false)}>Reject</button></p>}
    </section>
  )
}

function ChangeSection({ s, onClose, onDone }: { s: any; onClose: () => void; onDone: () => void }) {
  const [v, set] = useState({ batchId: '', from: s.section ? today() : s.joined_on })
  const sections = useSections(true).filter((b) => b.id !== s.batch_id)
  const save = useSave()
  return (
    <Dialog title={s.section ? 'Change section' : 'Choose section'} onClose={onClose}>
      <Form busy={save.busy} error={save.error} save="Save section" onSubmit={() => save.run(async () => { await api('POST', `/students/${s.id}/section`, v); onDone() })}>
        <Select label="Section" blank="Choose a section" value={v.batchId} error={save.fields.batchId} onChange={(batchId) => set({ ...v, batchId })} options={sections.map((b) => ({ value: b.id, label: `${b.standard} ${b.name}${b.status === 'future' ? `, ${b.year}` : ''}` }))} />
        <Text label="First day there" type="date" value={v.from} error={save.fields.from} help={s.section ? `Attendance before this day stays with ${s.section}. Electives must be chosen again.` : undefined} onChange={(from) => set({ ...v, from })} />
      </Form>
    </Dialog>
  )
}

function Exit({ s, onClose, onDone }: { s: any; onClose: () => void; onDone: () => void }) {
  const [v, set] = useState({ on: today(), tcNo: '', reason: '' })
  const save = useSave()
  return (
    <Dialog title={`${s.name} is leaving`} onClose={onClose}>
      <Form busy={save.busy} error={save.error} save="Record exit" onSubmit={() => save.run(async () => { await api('POST', `/students/${s.id}/exit`, v); onDone() })}>
        <div className="pair">
          <Text label="Last day" type="date" max={today()} value={v.on} error={save.fields.on} onChange={(on) => set({ ...v, on })} />
          <Text label="TC number" value={v.tcNo} error={save.fields.tcNo} onChange={(tcNo) => set({ ...v, tcNo })} />
        </div>
        <Text label="Reason" value={v.reason} error={save.fields.reason} onChange={(reason) => set({ ...v, reason })} />
      </Form>
    </Dialog>
  )
}

function AskParent({ s, onClose }: { s: any; onClose: () => void }) {
  const [url, setUrl] = useState('')
  const save = useSave()
  const toast = useToast()
  return (
    <Dialog title="Ask parent for missing details" onClose={onClose}>
      {url ? <>
        <p>Let the parent scan this, or send them the link. It works once, for 48 hours.</p>
        <div className="qr" role="img" aria-label="QR code with the link" dangerouslySetInnerHTML={{ __html: renderSVG(url) }} />
        <p className="link">{url}</p>
        <footer><button className="main" onClick={() => navigator.clipboard.writeText(url).then(() => toast('Link copied'), () => toast('Could not copy. Select the link instead.'))}>Copy link</button></footer>
      </> : <>
        <p>Makes a link where the parent fills in the empty fields. They see only {s.first_name}’s first name and the school’s name, never the details you already have. You check what they send before it is saved.</p>
        <p className="hint">Anyone with the link can use it, so send it only to the parent. A new link stops the old one.</p>
        <Problem error={save.error} />
        <footer><button className="main" disabled={save.busy} onClick={() => save.run(async () => setUrl(location.origin + (await api('POST', `/students/${s.id}/link`)).path))}>Make link</button></footer>
      </>}
    </Dialog>
  )
}
