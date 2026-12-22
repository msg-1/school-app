import { Plus, UserPlus } from 'lucide-react'
import { useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router'
import { api } from '../api'
import { Confirm, Dialog, Facts, Form, Page, Panel, Problem, Select, Text, useCan, useLoad, useMe, useSave, useToast } from '../ui'
import { Conversation } from './Diary'
import { SectionFeeList } from './Fees'
import { ChangeSection } from './Student'
import { Pager } from './Students'

type Batch = { id: string; name: string; standard: string; standard_id: string; course: string; year: string; year_id: string; status: string; class_teacher_id: string | null; class_teacher: string; subjects: number; students: number; without_teacher: number }
type Teacher = { id: string; name: string }
const options = (t?: Teacher[]) => t?.map((x) => ({ value: x.id, label: x.name })) ?? []

export function Sections() {
  const { id } = useParams()
  const batches = useLoad<Batch[]>('/batches')
  const years = useLoad<any[]>('/years')
  const [picked, setPicked] = useState('')
  const [find, setFind] = useState('')
  const [cls, setCls] = useState('')
  const [adding, setAdding] = useState(false)
  const can = useCan('batches')
  const go = useNavigate()
  const year = picked || batches.data?.find((b) => b.id === id)?.year_id || years.data?.find((y) => y.status === 'current')?.id
  const reload = () => { void batches.reload(); void years.reload() }
  const all = batches.data?.filter((b) => b.year_id === year)
  const words = find.trim().toLowerCase()
  const rows = all?.filter((b) => (!words || `${b.standard} ${b.name} ${b.class_teacher}`.toLowerCase().includes(words)) && (!cls || (cls === 'teacher' ? !b.class_teacher || b.without_teacher > 0 : b.standard_id === cls)))
  return (
    <Page title="Sections" note="One section is one classroom for one year." action={can && <div className="actions"><Link className="button" to="/promote">Move to next year</Link><button className="main" onClick={() => setAdding(true)}><Plus />Add section</button></div>}>
      <div className={id ? 'diary chosen' : 'diary'}>
        <div className="people">
          <div className="filters">
            <input type="search" aria-label="Find a section or class teacher" placeholder="Section or class teacher" value={find} onChange={(e) => setFind(e.target.value)} />
            <select aria-label="Show" value={cls} onChange={(e) => setCls(e.target.value)}><option value="">All classes</option><option value="teacher">Needs a teacher</option>{[...new Map(all?.map((b) => [b.standard_id, b.standard]))].map(([v, label]) => <option key={v} value={v}>{label}</option>)}</select>
            {years.data && years.data.length > 1 && <select aria-label="Academic year" value={year} onChange={(e) => { setPicked(e.target.value); setCls('') }}>{years.data.map((y) => <option key={y.id} value={y.id}>{y.name}{y.status === 'current' ? ' (this year)' : ''}</option>)}</select>}
          </div>
          <Problem error={batches.error ?? years.error} />
          {!rows && !batches.error && <p className="wait">Loading…</p>}
          {rows && !rows.length && <p className="faint">{all!.length ? 'No section matches.' : can ? 'No sections in this year yet. Add one for each classroom, such as Class 5 A.' : 'You have no sections in this year.'}</p>}
          {rows?.map((b) => <Link key={b.id} to={`/sections/${b.id}`} className={b.id === id ? 'on' : ''} aria-current={b.id === id ? 'page' : undefined}><b>{b.standard} {b.name}</b>{(!b.class_teacher || b.without_teacher > 0) && <em className="mark">Needs a teacher</em>}<small>{b.students} {b.students === 1 ? 'student' : 'students'}</small></Link>)}
        </div>
        <div>{id ? <><Link className="back" to="/sections">All sections</Link><Section key={id} id={id} can={can} onChange={reload} /></> : <p className="empty">Select a section to see its fees, subjects, students and diary.</p>}</div>
      </div>
      {adding && <Add years={years.data ?? []} onClose={() => setAdding(false)} onDone={(made) => { setAdding(false); reload(); go(`/sections/${made}`) }} />}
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

/** One section, beside the list. Each part opens and closes. */
function Section({ id, can, onChange }: { id: string; can: boolean; onChange: () => void }) {
  const { data: b, error, reload: load } = useLoad(`/batches/${id}`)
  const { me } = useMe()
  if (!b) return error ? <Problem error={error} /> : <p className="wait">Loading…</p>
  const reload = async () => { await load(); onChange() }
  const now = b.status !== 'passed'
  const edits = can && now
  const chooses = now && b.subjectList.some((x: any) => x.is_elective) && (me.access.students === 'edit' || (me.access.students === 'own' && b.class_teacher_id === me.staffId))
  const open = b.subjectList.filter((x: any) => !x.teacher_id).length
  const name = `${b.standard} ${b.name}`
  return (
    <>
      <header className="who"><h2>{name}</h2><p>{b.year}{b.status === 'current' ? ', this year' : b.status === 'future' ? ', not started yet' : '. This year is over, so nothing here can change.'}</p></header>
      <Panel title="Section details" note={b.class_teacher || 'No class teacher'} start><SectionDetails b={b} can={edits} reload={reload} onRemoved={onChange} /></Panel>
      {me.access.fees !== 'none' && <Panel title="Fees"><SectionFeeList batch={b.id} /></Panel>}
      <Panel title="Subjects and teachers" note={open ? `${open} of ${b.subjectList.length} need a teacher` : `${b.subjectList.length} subjects`}><Subjects b={b} can={edits} reload={reload} /></Panel>
      {me.access.students !== 'none' && <Panel title="Students" note={`${b.students ?? ''}`}><SectionStudents b={b} name={name} chooses={chooses} onChange={onChange} /></Panel>}
      {now && me.access.diary !== 'none' && <Panel title="Diary" note="Every parent in this section reads it"><Conversation batch={b.id} title={name} /></Panel>}
      {b.status === 'current' && me.access.attendance !== 'none' && <p className="after"><Link to={`/attendance?batch=${b.id}`}>Open the attendance register</Link></p>}
    </>
  )
}

function SectionDetails({ b, can, reload, onRemoved }: { b: any; can: boolean; reload: () => Promise<void>; onRemoved: () => void }) {
  const [v, set] = useState({ name: b.name as string, classTeacherId: (b.class_teacher_id ?? '') as string })
  const [removing, setRemoving] = useState(false)
  const teachers = useLoad<Teacher[]>(can ? '/batches/teachers' : null)
  const s = useSave()
  const toast = useToast()
  const go = useNavigate()
  return (
    <>
      <Facts rows={[['Class', b.standard], ['Board', b.course], ['Year', b.year], ...(can ? [] : [['Class teacher', b.class_teacher || 'None'] as [string, string]])]} />
      {can && <div className="after"><Form busy={s.busy} error={s.error} save="Save section" extra={<button type="button" onClick={() => setRemoving(true)}>Remove</button>}
        onSubmit={() => s.run(async () => { await api('PUT', `/batches/${b.id}`, { name: v.name, classTeacherId: v.classTeacherId || null }); toast('Section saved'); await reload() })}>
        <div className="pair">
          <Text label="Section" value={v.name} error={s.fields.name} onChange={(name) => set({ ...v, name })} />
          <Select label="Class teacher" blank="None" value={v.classTeacherId} onChange={(classTeacherId) => set({ ...v, classTeacherId })} options={options(teachers.data)} />
        </div>
      </Form></div>}
      {removing && <Confirm title="Remove section?" action="Remove section" onClose={() => setRemoving(false)} onYes={async () => { await api('DELETE', `/batches/${b.id}`); toast('Section removed'); onRemoved(); go('/sections') }}>{b.standard} {b.name}, {b.year} and its teacher list are removed.</Confirm>}
    </>
  )
}

function Subjects({ b, can, reload }: { b: any; can: boolean; reload: () => Promise<void> }) {
  const teachers = useLoad<Teacher[]>(can ? '/batches/teachers' : null)
  const t = useSave()
  return (
    <>
      {can && <p className="hint">Choose who teaches each subject. Each choice saves straight away.</p>}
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
    </>
  )
}

function SectionStudents({ b, name, chooses, onChange }: { b: any; name: string; chooses: boolean; onChange: () => void }) {
  const [page, setPage] = useState(1)
  const { data, error, reload } = useLoad(`/students?batch=${b.id}&page=${page}`)
  const [moving, setMoving] = useState<any>()
  // One student's electives, or everyone's.
  const [electives, setElectives] = useState<any>()
  const { me } = useMe()
  const toast = useToast()
  const edits = me.access.students === 'edit' && b.status !== 'passed'
  const admits = b.status !== 'passed' && (edits || (me.access.students === 'own' && b.class_teacher_id === me.staffId))
  return (
    <>
      {(admits || chooses) && <p className="actions">{admits && <Link className="button main" to={`/admissions?batch=${b.id}`}><UserPlus />Add new student</Link>}{chooses && data?.total > 0 && <button onClick={() => setElectives('all')}>Manage electives</button>}</p>}
      <Problem error={error} />
      {data && !data.rows.length && <p className="faint">{b.status === 'passed' ? 'Everyone has moved on from this section.' : 'No students yet.'}</p>}
      <ul className="scores after">{data?.rows.map((s: any) => (
        <li key={s.id}><Link to={`/students/${s.id}`}><b>{s.name}</b><span>{s.admission_no}</span></Link>
          {chooses && <button className="quiet" aria-label={`Electives of ${s.name}`} onClick={() => setElectives(s)}>Electives</button>}
          {edits && <button className="quiet" aria-label={`Change section of ${s.name}`} onClick={() => setMoving(s)}>Change section</button>}</li>
      ))}</ul>
      {data && <Pager page={page} size={data.size} total={data.total} onPage={setPage} />}
      {moving && <ChangeSection s={{ id: moving.id, section: name, batch_id: b.id }} onClose={() => setMoving(undefined)} onDone={() => { setMoving(undefined); toast('Section saved'); void reload(); onChange() }} />}
      {electives && <Dialog title={electives === 'all' ? `Electives of ${name}` : `Electives of ${electives.name}`} onClose={() => setElectives(undefined)}><Electives batchId={b.id} only={electives === 'all' ? undefined : electives.id} /></Dialog>}
    </>
  )
}

function Electives({ batchId, only }: { batchId: string; only?: string }) {
  const { data, error, reload } = useLoad(`/students/electives/${batchId}`)
  const s = useSave()
  const save = (studentIds: string[], subjectId: string, on: boolean) => s.run(async () => { await api('PUT', `/students/electives/${batchId}`, { studentIds, subjectId, on }); await reload() })
  if (!data) return error ? <Problem error={error} /> : <p className="wait">Loading…</p>
  const one = data.students.find((c: any) => c.id === only)
  return (
    <>
      <p className="hint">Each tick saves straight away.</p>
      <Problem error={s.error} />
      {one ? data.subjects.map((x: any) => <label key={x.id} className="switch"><input type="checkbox" disabled={s.busy} checked={one.subjects.includes(x.id)} onChange={(e) => save([one.id], x.id, e.target.checked)} /><span>{x.name}</span></label>) : (
        <div className="scroll"><table><thead><tr><th>Student</th>{data.subjects.map((x: any) => <th key={x.id}>{x.name}</th>)}</tr></thead>
          <tbody>
            <tr><th scope="row">Everyone</th>{data.subjects.map((x: any) => { const all = data.students.every((c: any) => c.subjects.includes(x.id)); return <td key={x.id}><input type="checkbox" aria-label={`Everyone takes ${x.name}`} disabled={s.busy} checked={all} onChange={() => save(data.students.filter((c: any) => c.subjects.includes(x.id) === all).map((c: any) => c.id), x.id, !all)} /></td> })}</tr>
            {data.students.map((c: any) => (
              <tr key={c.id}><th scope="row">{c.name}</th>{data.subjects.map((x: any) => (
                <td key={x.id}><input type="checkbox" aria-label={`${c.name} takes ${x.name}`} disabled={s.busy} checked={c.subjects.includes(x.id)} onChange={(e) => save([c.id], x.id, e.target.checked)} /></td>
              ))}</tr>
            ))}
          </tbody></table></div>
      )}
    </>
  )
}
