import { KeyRound, Plus, UserPlus } from 'lucide-react'
import { useState } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router'
import { api, names } from '../api'
import { Alone, Confirm, Dialog, Facts, Field, Form, type NewLogin, NewLogins, Page, Panel, Problem, SaveBar, Search, Select, type Sort, sorted, Split, Text, useCan, useLoad, useMe, useSave, useToast } from '../ui'
import { Conversation, DiaryRow, useDiary } from './Diary'
import { SectionFeeList } from './Fees'
import { ChangeSection } from './Student'
import { Pager } from './Students'

type Batch = { id: string; name: string; standard: string; standard_id: string; course: string; course_names: string; year: string; year_id: string; status: string; class_teacher_id: string | null; class_teacher: string; other_names: string; subjects: number; students: number; without_teacher: number }
type Teacher = { id: string; name: string }
const options = (t?: Teacher[]) => t?.map((x) => ({ value: x.id, label: x.name })) ?? []

export function Sections() {
  const { id } = useParams()
  const batches = useLoad<Batch[]>('/batches')
  const years = useLoad<any[]>('/years')
  const [picked, setPicked] = useState('')
  const [find, setFind] = useState('')
  const [show, setShow] = useState('')
  const [sort, setSort] = useState<Sort>('class')
  const can = useCan('batches')
  const go = useNavigate()
  const year = picked || batches.data?.find((b) => b.id === id)?.year_id || years.data?.find((y) => y.status === 'current')?.id
  const reload = () => { void batches.reload(); void years.reload() }
  const all = batches.data?.filter((b) => b.year_id === year)
  const words = find.trim().toLowerCase()
  const needs = (b: Batch) => !b.class_teacher || b.without_teacher > 0
  const rows = sorted(all?.filter((b) => (!words || `${b.standard} ${b.name} ${b.class_teacher} ${b.other_names} ${b.course_names}`.toLowerCase().includes(words)) && (!show || needs(b))), sort, (b) => `${b.standard} ${b.name}`)
  return (
    <Page title="Sections" note="One section is one classroom for one year." action={can && <Link className="button" to="/promote">Move to next year</Link>}>
      <Split id={id} base="/sections" all="All sections" add={can && 'Add new section'} rows={rows} error={batches.error ?? years.error} reload={reload}
        filters={<>
          <Search label="Section, board or teacher" value={find} onChange={setFind} sorts={['class', 'az', 'za']} sort={sort} onSort={setSort} />
          <select aria-label="Show" value={show} onChange={(e) => setShow(e.target.value)}><option value="">All sections</option><option value="teacher">Needs a teacher</option></select>
          {years.data && years.data.length > 1 && <select aria-label="Academic year" value={year} onChange={(e) => { setPicked(e.target.value) }}>{years.data.map((y) => <option key={y.id} value={y.id}>{y.name}{y.status === 'current' ? ' (this year)' : ''}</option>)}</select>}
        </>}
        empty={all?.length ? 'No section matches.' : can ? 'No sections in this year yet. Add one for each classroom, such as Class 5 A.' : 'You have no sections in this year.'}
        item={(b) => ({ title: `${b.standard} ${b.name}`, group: sort === 'class' && b.course_names, note: `${sort === 'class' ? '' : `${b.course}. `}${b.students} ${b.students === 1 ? 'student' : 'students'}`, mark: needs(b) && 'Needs a teacher' })}>
        {id === 'new' ? can && years.data && <Add years={years.data} onDone={(made) => { reload(); go(`/sections/${made}`) }} /> : <Section id={id!} can={can} />}
      </Split>
    </Page>
  )
}

function Add({ years, onDone }: { years: any[]; onDone: (id: string) => void }) {
  const [params] = useSearchParams()
  const open = years.filter((y) => y.status !== 'passed').reverse()
  const [v, set] = useState({ standardId: params.get('class') ?? '', name: '', yearId: open.find((y) => y.status === 'current')?.id ?? '', classTeacherId: '' })
  const classes = useLoad<any[]>('/batches/classes')
  const teachers = useLoad<Teacher[]>('/batches/teachers')
  const s = useSave()
  const go = useNavigate()
  const year = open.find((y) => y.id === v.yearId)
  // A board that stops after a year takes no sections for a later one.
  const stopped = (c: any) => !!c.last_year_starts && year?.starts_on > c.last_year_starts
  const boards = classes.data?.filter((c) => c.classes.length)
  const board = boards?.find((c) => c.classes.some((x: any) => x.id === v.standardId))
  if (boards && !boards.length) return <Page title="Add section"><p>Add your classes and subjects first. Sections are made from them.</p><p className="after"><Link className="button main" to="/classes">Go to classes</Link></p></Page>
  return (
    <Alone title="Add section" onClose={() => go('/sections')}>
      <Form busy={s.busy} error={s.error} save="Add section" disabled={!v.standardId} onSubmit={() => s.run(async () => onDone((await api('POST', '/batches', { ...v, classTeacherId: v.classTeacherId || null })).id))}>
        <Field label="Class or grade (board)" error={s.fields.standardId} help={board ? `${names(board)}. The section gets the subjects of this class.` : 'The section gets the subjects of this class.'}>{(p) => (
          <select {...p} value={v.standardId} onChange={(e) => set({ ...v, standardId: e.target.value })}><option value="">Choose a class</option>
            {boards?.map((c) => <optgroup key={c.id} label={`${names(c)}${stopped(c) ? ` (stops after ${c.last_year})` : ''}`} disabled={stopped(c)}>{c.classes.map((x: any) => <option key={x.id} value={x.id}>{names(x)}</option>)}</optgroup>)}
          </select>)}</Field>
        <div className="pair">
          <Text label="Section name" value={v.name} error={s.fields.name} placeholder="A" help="Such as A or Lotus." onChange={(name) => set({ ...v, name })} />
          <Select label="Class teacher" blank="Choose later" value={v.classTeacherId} onChange={(classTeacherId) => set({ ...v, classTeacherId })} options={options(teachers.data)} />
          <Select label="When does this section run?" value={v.yearId} error={s.fields.yearId} help={open.length < 2 ? 'To plan for next year, first add that year in School settings.' : undefined} onChange={(yearId) => set({ ...v, yearId })} options={open.map((y) => ({ value: y.id, label: `${y.status === 'current' ? 'This year' : 'Next year'} (${y.name})` }))} />
        </div>
      </Form>
    </Alone>
  )
}

/** One section, beside the list. Each part opens and closes. */
function Section({ id, can }: { id: string; can: boolean }) {
  const { data: b, error, reload } = useLoad(`/batches/${id}`)
  const { me } = useMe()
  const [diary, setDiary] = useDiary()
  if (!b) return error ? <Problem error={error} /> : <p className="wait">Loading…</p>
  const now = b.status !== 'passed'
  const edits = can && now
  const chooses = now && b.subjectList.some((x: any) => x.is_elective) && (me.access.students === 'edit' || (me.owns.includes('students') && b.class_teacher_id === me.staffId))
  const open = b.subjectList.filter((x: any) => !x.teacher_id).length
  const name = `${b.standard} ${b.name}`
  if (diary && now && me.access.diary !== 'none') return <Conversation batch={b.id} title={name} note="Announcements. Every parent and student here reads them" onBack={() => setDiary(false)} />
  return (
    <>
      <header className="who"><h2>{name}</h2><p>{b.year}{b.status === 'current' ? ', this year' : b.status === 'future' ? ', not started yet' : '. This year is over, so nothing here can change.'}</p></header>
      <Panel title="Section details" note={b.class_teacher || 'No class teacher'} start><SectionDetails b={b} can={edits} reload={reload} /></Panel>
      {me.access.fees !== 'none' && <Panel title="Fees"><SectionFeeList batch={b.id} /></Panel>}
      <Panel title="Subjects and teachers" note={open ? `${open} of ${b.subjectList.length} need a teacher` : `${b.subjectList.length} subjects`}><Subjects b={b} can={edits} reload={reload} /></Panel>
      {me.access.students !== 'none' && <Panel title="Students" note={`${b.students ?? ''}`}><SectionStudents b={b} name={name} chooses={chooses} /></Panel>}
      {now && me.access.diary !== 'none' && <DiaryRow note="Announcements to every parent and student here" onOpen={() => setDiary(true)} />}
      {b.status === 'current' && me.access.attendance !== 'none' && <p className="after"><Link to={`/attendance?batch=${b.id}`}>Open the attendance register</Link></p>}
    </>
  )
}

function SectionDetails({ b, can, reload }: { b: any; can: boolean; reload: () => Promise<void> }) {
  const [v, set] = useState({ name: b.name as string, classTeacherId: (b.class_teacher_id ?? '') as string })
  const [removing, setRemoving] = useState(false)
  const teachers = useLoad<Teacher[]>(can ? '/batches/teachers' : null)
  const s = useSave()
  const toast = useToast()
  const go = useNavigate()
  // The level, then the class with the names other boards use for it.
  const grade: [string, string] = ['Class / grade (board)', `${b.course_names} · ${names({ name: b.standard, other_names: b.other_names })}`]
  if (!can) return <Facts rows={[grade, ['Section', b.name], ['Class teacher', b.class_teacher || 'None']]} />
  return (
    <>
      <Facts rows={[grade]} />
      <p className="hint after">This decides the subjects, the syllabus and the next class. If it is wrong, remove the section and add it under the right class.</p>
      <div className="after"><Form busy={s.busy} error={s.error} save="Save section" extra={<button type="button" onClick={() => setRemoving(true)}>Remove section</button>}
        onSubmit={() => s.run(async () => { await api('PUT', `/batches/${b.id}`, { name: v.name, classTeacherId: v.classTeacherId || null }); toast('Section saved'); await reload() })}>
        <div className="pair">
          <Text label="Section" value={v.name} error={s.fields.name} onChange={(name) => set({ ...v, name })} />
          <Select label="Class teacher" blank="None" value={v.classTeacherId} onChange={(classTeacherId) => set({ ...v, classTeacherId })} options={options(teachers.data)} />
        </div>
      </Form></div>
      {removing && <Confirm title="Remove section?" action="Remove section" onClose={() => setRemoving(false)} onYes={async () => { await api('DELETE', `/batches/${b.id}`); toast('Section removed'); go('/sections') }}>{b.standard} {b.name}, {b.year} and its teacher list are removed.</Confirm>}
    </>
  )
}

function Subjects({ b, can, reload }: { b: any; can: boolean; reload: () => Promise<void> }) {
  const teachers = useLoad<Teacher[]>(can ? '/batches/teachers' : null)
  const [draft, setDraft] = useState<Record<string, string>>({})
  const s = useSave()
  const toast = useToast()
  const changed = b.subjectList.filter((x: any) => draft[x.id] !== undefined && draft[x.id] !== (x.teacher_id ?? ''))
  return (
    <>
      <Problem error={s.error} />
      <ul className="subjects">
        {b.subjectList.map((x: any) => (
          <li key={x.id} className={changed.includes(x) ? 'changed' : ''}>
            <span>{x.name}{x.is_elective && <small> Elective</small>}</span>
            {can ? (
              <select aria-label={`Teacher for ${x.name}`} value={draft[x.id] ?? x.teacher_id ?? ''} disabled={s.busy || !teachers.data} onChange={(e) => setDraft({ ...draft, [x.id]: e.target.value })}>
                <option value="">No teacher</option>
                {teachers.data?.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
              </select>
            ) : <span>{x.teacher || 'No teacher'}</span>}
          </li>
        ))}
      </ul>
      {can && changed.length > 0 && <SaveBar changes={changed.length} busy={s.busy} onCancel={() => setDraft({})} onSave={() => s.run(async () => {
        try {
          for (const x of changed) await api('PUT', `/batches/${b.id}/subjects/${x.id}`, { teacherId: draft[x.id] || null })
          toast('Teachers saved')
        } finally {
          // If one fails, those before it are saved and the rest stay marked.
          await reload()
        }
      })} />}
    </>
  )
}

function SectionStudents({ b, name, chooses }: { b: any; name: string; chooses: boolean }) {
  const [page, setPage] = useState(1)
  const { data, error, reload } = useLoad(`/students?batch=${b.id}&page=${page}`)
  const [moving, setMoving] = useState<any>()
  const [electives, setElectives] = useState(false)
  const [logins, setLogins] = useState(false)
  const [made, setMade] = useState<NewLogin[]>()
  const { me } = useMe()
  const toast = useToast()
  const edits = me.access.students === 'edit' && b.status !== 'passed'
  const admits = b.status !== 'passed' && (edits || (me.owns.includes('students') && b.class_teacher_id === me.staffId))
  if (electives) return <Electives batchId={b.id} onClose={() => setElectives(false)} />
  return (
    <>
      {(admits || chooses) && <p className="actions">{admits && <Link className="button main" to={`/admissions?batch=${b.id}`}><UserPlus />Add new student</Link>}{chooses && data?.total > 0 && <button onClick={() => setElectives(true)}>Manage electives</button>}{admits && data?.total > 0 && <button onClick={() => setLogins(true)}><KeyRound />Create student logins</button>}</p>}
      <Problem error={error} />
      {data && !data.rows.length && <p className="faint">{b.status === 'passed' ? 'Everyone has moved on from this section.' : 'No students yet.'}</p>}
      <ul className="scores after">{data?.rows.map((s: any) => (
        <li key={s.id}><Link to={`/students/${s.id}`}><b>{s.name}</b><span>{s.admission_no}</span></Link>
          {edits && <button className="quiet" aria-label={`Change section of ${s.name}`} onClick={() => setMoving(s)}>Change section</button>}</li>
      ))}</ul>
      {data && <Pager page={page} size={data.size} total={data.total} onPage={setPage} />}
      {logins && <Confirm title={`Create student logins for ${name}?`} action="Create logins" danger={false} onClose={() => setLogins(false)} onYes={async () => { const r = await api('POST', '/students/logins', { batchId: b.id }); setLogins(false); if (r.length) setMade(r); else toast('Everyone here already has a login') }}>Every student here without a login gets one. Those who have one are not changed. Small children can use their parent’s login instead.</Confirm>}
      {made && <Dialog title={`Student logins for ${name}`} onClose={() => setMade(undefined)}><NewLogins list={made} /><footer><button onClick={() => setMade(undefined)}>Done</button></footer></Dialog>}
      {moving && <ChangeSection s={{ id: moving.id, section: name, batch_id: b.id }} onClose={() => setMoving(undefined)} onDone={() => { setMoving(undefined); toast('Section saved'); void reload() }} />}
    </>
  )
}

/** Each student with a box for Elective 1, Elective 2 and so on. Nothing is kept until Save. */
function Electives({ batchId, onClose }: { batchId: string; onClose: () => void }) {
  const { data, error } = useLoad<{ subjects: { id: string; name: string }[]; students: { id: string; name: string; subjects: string[] }[] }>(`/students/electives/${batchId}`)
  // Empty text stands for a box with nothing chosen yet.
  const [draft, setDraft] = useState<Record<string, string[]>>({})
  const [every, setEvery] = useState('')
  const s = useSave()
  const toast = useToast()
  if (!data) return error ? <Problem error={error} /> : <p className="wait">Loading…</p>
  const order = data.subjects.map((x) => x.id)
  const saved = (c: { subjects: string[] }) => order.filter((x) => c.subjects.includes(x))
  const boxes = (c: { id: string; subjects: string[] }) => { const now = draft[c.id] ?? saved(c); return now.length < Math.min(2, order.length) ? [...now, ...Array<string>(Math.min(2, order.length) - now.length).fill('')] : now }
  const chosen = (c: { id: string; subjects: string[] }) => boxes(c).filter(Boolean)
  const changed = data.students.filter((c) => [...chosen(c)].sort().join() !== [...c.subjects].sort().join())
  const forAll = (on: boolean) => setDraft(Object.fromEntries(data.students.map((c) => [c.id, on ? [...new Set([...chosen(c), every])] : chosen(c).filter((x) => x !== every)])))
  return (
    <>
      <div className="every"><select aria-label="Elective for everyone" value={every} onChange={(e) => setEvery(e.target.value)}><option value="">Choose an elective for everyone</option>{data.subjects.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select>
        <button disabled={!every} onClick={() => forAll(true)}>Give to everyone</button><button disabled={!every} onClick={() => forAll(false)}>Take from everyone</button></div>
      <Problem error={s.error} />
      <ul className="electives">{data.students.map((c) => {
        const now = boxes(c)
        const set = (next: string[]) => setDraft({ ...draft, [c.id]: next })
        return (
          <li key={c.id} className={changed.includes(c) ? 'changed' : ''}><b>{c.name}</b>
            <div>{now.map((x, i) => (
              <label key={i}><small>Elective {i + 1}</small><select aria-label={`Elective ${i + 1} of ${c.name}`} value={x} disabled={s.busy} onChange={(e) => set(now.map((y, k) => (k === i ? e.target.value : y)))}>
                <option value="">None</option>{data.subjects.filter((y) => y.id === x || !now.includes(y.id)).map((y) => <option key={y.id} value={y.id}>{y.name}</option>)}</select></label>
            ))}{now.length < order.length && <button className="add" aria-label={`Add an elective for ${c.name}`} onClick={() => set([...now, ''])}><Plus />Add</button>}</div></li>
        )
      })}</ul>
      <SaveBar changes={changed.length} busy={s.busy} onCancel={onClose} onSave={() => s.run(async () => { await api('PUT', `/students/electives/${batchId}`, { choices: changed.map((c) => ({ studentId: c.id, subjectIds: chosen(c) })) }); toast('Electives saved'); onClose() })} />
    </>
  )
}
