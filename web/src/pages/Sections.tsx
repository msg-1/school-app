import { Plus } from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router'
import { api } from '../api'
import { Confirm, Dialog, Form, Page, Problem, Register, Select, Text, useCan, useLoad, useMe, useSave, useToast } from '../ui'

type Batch = { id: string; name: string; standard: string; course: string; year: string; year_id: string; status: string; class_teacher_id: string | null; class_teacher: string; subjects: number; students: number; without_teacher: number }
type Teacher = { id: string; name: string }
const options = (t?: Teacher[]) => t?.map((x) => ({ value: x.id, label: x.name })) ?? []

export function Sections() {
  const batches = useLoad<Batch[]>('/batches')
  const years = useLoad<any[]>('/years')
  const [picked, setPicked] = useState('')
  const [open, setOpen] = useState<string>()
  const [adding, setAdding] = useState(false)
  const can = useCan('batches')
  const year = picked || years.data?.find((y) => y.status === 'current')?.id
  const reload = () => { void batches.reload(); void years.reload() }
  return (
    <Page title="Sections" note="One section is one classroom for one year." action={can && <div className="actions"><Link className="button" to="/promote">Move to next year</Link><button className="main" onClick={() => setAdding(true)}><Plus />Add section</button></div>}>
      {years.data && years.data.length > 1 && (
        <div className="filters"><select aria-label="Academic year" value={year} onChange={(e) => setPicked(e.target.value)}>{years.data.map((y) => <option key={y.id} value={y.id}>{y.name}{y.status === 'current' ? ' (this year)' : ''}</option>)}</select></div>
      )}
      <Register rows={years.data && batches.data?.filter((b) => b.year_id === year)} error={batches.error ?? years.error} onOpen={(b) => setOpen(b.id)}
        empty={<p>{can ? 'No sections in this year yet. Add one for each classroom, such as Class 5 A.' : 'You have no sections in this year.'}</p>}>
        {(b) => <>
          <b>{b.standard} {b.name}</b>
          <span>{b.students} {b.students === 1 ? 'student' : 'students'}</span>
          <span>{b.class_teacher || <em className="mark">No class teacher</em>}</span>
          <span>{b.without_teacher ? <em className="mark">{b.without_teacher} of {b.subjects} subjects need a teacher</em> : `${b.subjects} subjects`}</span>
        </>}
      </Register>
      {adding && <Add years={years.data ?? []} onClose={() => setAdding(false)} onDone={(id) => { setAdding(false); reload(); setOpen(id) }} />}
      {open && <Section id={open} can={can} onClose={() => { setOpen(undefined); reload() }} />}
    </Page>
  )
}

function Add({ years, onClose, onDone }: { years: any[]; onClose: () => void; onDone: (id: string) => void }) {
  const open = years.filter((y) => y.status !== 'passed')
  const [v, set] = useState({ standardId: '', name: 'A', yearId: open.find((y) => y.status === 'current')?.id ?? '', classTeacherId: '' })
  const classes = useLoad<any[]>('/batches/classes')
  const teachers = useLoad<Teacher[]>('/batches/teachers')
  const s = useSave()
  if (classes.data && !classes.data.some((c) => c.classes.length))
    return <Dialog title="Add section" onClose={onClose}><p>Add your classes and subjects first. Sections are made from them.</p><footer><Link className="button main" to="/classes">Go to classes</Link></footer></Dialog>
  return (
    <Dialog title="Add section" onClose={onClose}>
      <Form busy={s.busy} error={s.error} save="Add section" onSubmit={() => s.run(async () => onDone((await api('POST', '/batches', { ...v, classTeacherId: v.classTeacherId || null })).id))}>
        <Select label="Class" blank="Choose a class" value={v.standardId} error={s.fields.standardId} onChange={(standardId) => set({ ...v, standardId })}
          options={classes.data?.flatMap((c) => c.classes.map((x: any) => ({ value: x.id, label: `${x.name} (${c.name})` }))) ?? []} />
        <div className="pair">
          <Text label="Section" value={v.name} error={s.fields.name} help="Such as A or Lotus." onChange={(name) => set({ ...v, name })} />
          <Select label="Year" value={v.yearId} error={s.fields.yearId} onChange={(yearId) => set({ ...v, yearId })} options={open.map((y) => ({ value: y.id, label: y.name }))} />
        </div>
        <Select label="Class teacher" blank="Choose later" value={v.classTeacherId} onChange={(classTeacherId) => set({ ...v, classTeacherId })} options={options(teachers.data)} />
      </Form>
    </Dialog>
  )
}

function Section({ id, can, onClose }: { id: string; can: boolean; onClose: () => void }) {
  const { data: b, error, reload } = useLoad(`/batches/${id}`)
  if (!b) return <Dialog title="Section" onClose={onClose}>{error ? <Problem error={error} /> : <p className="wait">Loading…</p>}</Dialog>
  return <Loaded key={b.id} b={b} can={can && b.status !== 'passed'} reload={reload} onClose={onClose} />
}

function Loaded({ b, can, reload, onClose }: { b: any; can: boolean; reload: () => Promise<void>; onClose: () => void }) {
  const [v, set] = useState({ name: b.name as string, classTeacherId: (b.class_teacher_id ?? '') as string })
  const [removing, setRemoving] = useState(false)
  const teachers = useLoad<Teacher[]>(can ? '/batches/teachers' : null)
  const s = useSave()
  const t = useSave()
  const toast = useToast()
  const { me } = useMe()
  const canChoose = b.status !== 'passed' && b.subjectList.some((x: any) => x.is_elective) && (me.access.students === 'edit' || (me.access.students === 'own' && b.class_teacher_id === me.staffId))
  const title = `${b.standard} ${b.name}, ${b.year}`
  if (removing) return <Confirm title="Remove section?" action="Remove section" onClose={() => setRemoving(false)} onYes={async () => { await api('DELETE', `/batches/${b.id}`); toast('Section removed'); onClose() }}>{title} and its teacher list are removed.</Confirm>
  return (
    <Dialog title={title} onClose={onClose}>
      {can ? (
        <Form busy={s.busy} error={s.error} save="Save section" extra={<button type="button" onClick={() => setRemoving(true)}>Remove</button>}
          onSubmit={() => s.run(async () => { await api('PUT', `/batches/${b.id}`, { name: v.name, classTeacherId: v.classTeacherId || null }); toast('Section saved'); await reload() })}>
          <div className="pair">
            <Text label="Section" value={v.name} error={s.fields.name} onChange={(name) => set({ ...v, name })} />
            <Select label="Class teacher" blank="None" value={v.classTeacherId} onChange={(classTeacherId) => set({ ...v, classTeacherId })} options={options(teachers.data)} />
          </div>
        </Form>
      ) : <p>Class teacher: <b>{b.class_teacher || 'none'}</b>{b.status === 'passed' && '. This year is over, so nothing here can change.'}</p>}
      <h3>Subject teachers</h3>
      {can && <p className="hint">Each choice saves straight away.</p>}
      <Problem error={t.error} />
      <ul className="subjects">
        {b.subjectList.map((x: any) => (
          <li key={x.id}>
            <span>{x.name}{x.is_elective && <small> Elective</small>}</span>
            {can ? (
              <select aria-label={`Teacher for ${x.name}`} value={x.teacher_id ?? ''} disabled={t.busy || !teachers.data} onChange={(e) => t.run(async () => {
                await api('PUT', `/batches/${b.id}/subjects/${x.id}`, { teacherId: e.target.value || null })
                await reload()
              })}>
                <option value="">No teacher</option>
                {teachers.data?.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
              </select>
            ) : <span>{x.teacher || 'No teacher'}</span>}
          </li>
        ))}
      </ul>
      {canChoose && <Electives batchId={b.id} />}
      {me.access.students !== 'none' && <p className="after"><Link to={`/students?batch=${b.id}`}>See the students</Link></p>}
    </Dialog>
  )
}

function Electives({ batchId }: { batchId: string }) {
  const { data, error, reload } = useLoad(`/students/electives/${batchId}`)
  const s = useSave()
  return (
    <details><summary>Who takes each elective</summary>
      <p className="hint">Each tick saves straight away.</p>
      <Problem error={error ?? s.error} />
      {data && (data.students.length ? (
        <div className="scroll"><table><thead><tr><th>Student</th>{data.subjects.map((x: any) => <th key={x.id}>{x.name}</th>)}</tr></thead>
          <tbody>{data.students.map((c: any) => (
            <tr key={c.id}><th scope="row">{c.name}</th>{data.subjects.map((x: any) => (
              <td key={x.id}><input type="checkbox" aria-label={`${c.name} takes ${x.name}`} disabled={s.busy} checked={c.subjects.includes(x.id)} onChange={(e) => s.run(async () => { await api('PUT', `/students/electives/${batchId}`, { studentId: c.id, subjectId: x.id, on: e.target.checked }); await reload() })} /></td>
            ))}</tr>
          ))}</tbody></table></div>
      ) : <p>No students in this section yet.</p>)}
    </details>
  )
}
