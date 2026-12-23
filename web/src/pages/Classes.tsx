import { CirclePlus, Trash2 } from 'lucide-react'
import { useState } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router'
import { api, count, names } from '../api'
import { newKey } from '../money'
import { Alone, Confirm, Facts, Form, Page, Search, Select, type Sort, sorted, Split, Text, useCan, useLoad, useMe, useSave, useToast, useUnsaved } from '../ui'

export function Classes() {
  const { id } = useParams()
  const [params] = useSearchParams()
  const { data, error, reload } = useLoad('/structure')
  const [find, setFind] = useState('')
  const [sort, setSort] = useState<Sort>('class')
  const can = useCan('school')
  const { me } = useMe()
  const go = useNavigate()
  const all: any[] | undefined = data?.courses.flatMap((c: any) => c.classes.map((k: any) => ({ ...k, board: c })))
  const words = find.trim().toLowerCase()
  const rows = sorted(all?.filter((k) => `${names(k)} ${names(k.board)} ${k.subjects.map((x: any) => x.name).join(' ')}`.toLowerCase().includes(words)), sort, (k) => k.name)
  const k = all?.find((x) => x.id === id)
  return (
    <Page title="Classes and subjects" note="Sections, the syllabus, tests and the timetable take their subjects from here.">
      <Split id={id} base="/classes" all="All classes" add={can && !!data?.courses.length && 'Add new class'} rows={rows} error={error} reload={reload}
        filters={<Search label="Find a class, board or subject" value={find} onChange={setFind} sorts={['class', 'az', 'za']} sort={sort} onSort={setSort} />}
        empty={all?.length ? 'No class matches.' : data?.courses.length ? 'No classes yet.' : <>Start with the boards your school runs. <Link to="/school/boards">Choose boards</Link></>}
        item={(x) => ({ title: names(x), group: sort === 'class' && names(x.board), note: `${sort === 'class' ? '' : `${x.board.name}. `}${count(x.subjects.length, 'subject')}` })}>
        {data && (id === 'new' ? can && <EditClass boards={data.courses} board={params.get('board') ?? ''} onDone={(made) => { void reload(); go(`/classes/${made}`) }} />
          : !k ? <p className="faint">This class is not on the list.</p>
          // New subjects get their ids after a save, so the form starts again from what was saved.
          : can ? <EditClass key={k.subjects.map((x: any) => x.id).join()} k={k} boards={data.courses} board={k.course_id} onDone={reload} />
          : <Page title={names(k)} note={names(k.board)}><Facts rows={k.subjects.map((x: any) => [x.name, [x.is_elective ? 'Elective' : 'Everyone', me.school!.modules.includes('exams') && ruleWords(rulesFrom(x))].filter(Boolean).join(', ')])} /></Page>)}
      </Split>
    </Page>
  )
}

type Rules = { pass: number | null; passOn: string; gradeOnly: boolean; partOf: string; theoryMax: number | null; internalMax: number | null }
type Row = Rules & { key: string; id: string | null; name: string; elective: boolean }
const PASS_ON = [{ value: 'total', label: 'Theory and internal together' }, { value: 'both', label: 'Theory and internal, each one' }, { value: 'theory', label: 'Theory alone' }]
const rulesFrom = (x: any): Rules => ({ pass: x.pass_percent, passOn: x.pass_on, gradeOnly: x.grade_only, partOf: x.part_of, theoryMax: x.theory_max, internalMax: x.internal_max })
/** Only what differs from the usual. */
const ruleWords = (r: Rules) => [r.gradeOnly && 'grade only', r.partOf && `part of ${r.partOf}`, r.pass !== null && `pass mark ${r.pass}%`, r.passOn === 'both' && 'pass theory and internal', r.passOn === 'theory' && 'pass on theory', r.theoryMax !== null && `${r.theoryMax} + ${r.internalMax ?? 0} marks`].filter(Boolean).join(', ')
const whole = (x: string) => (/\d/.test(x) ? Number(x.replace(/\D/g, '')) : null)
const blank = (): Row => ({ key: newKey(), id: null, name: '', elective: false, pass: null, passOn: 'total', gradeOnly: false, partOf: '', theoryMax: null, internalMax: null })

/** A class and its subjects. Nothing is kept until it is saved, and then all of it at once. */
function EditClass({ k, boards, board, onDone }: { k?: any; boards: any[]; board: string; onDone: (id: string) => void }) {
  const [start] = useState(() => ({ courseId: board, name: (k?.name ?? '') as string, otherNames: (k?.other_names ?? '') as string, subjects: (k?.subjects.map((x: any) => ({ key: x.id, id: x.id, name: x.name, elective: x.is_elective, ...rulesFrom(x) })) ?? [blank()]) as Row[] }))
  const [v, set] = useState(start)
  const [saved, setSaved] = useState(start)
  const [removing, setRemoving] = useState(false)
  const exams = useMe().me.school!.modules.includes('exams')
  const s = useSave()
  const toast = useToast()
  const go = useNavigate()
  useUnsaved(!s.busy && JSON.stringify(v) !== JSON.stringify(saved))
  const change = (key: string, x: Partial<Row>) => set({ ...v, subjects: v.subjects.map((r) => (r.key === key ? { ...r, ...x } : r)) })
  const removed = start.subjects.filter((r) => r.id && !v.subjects.some((x) => x.id === r.id))
  const Frame = k ? Page : Alone
  return (
    <Frame title={k ? names(k) : 'Add class'} onClose={() => go('/classes')}>
      <Form busy={s.busy} error={s.error} save={k ? 'Save class' : 'Add class'} disabled={!v.courseId} extra={k && <button type="button" onClick={() => setRemoving(true)}><Trash2 />Delete class</button>}
        onSubmit={() => s.run(async () => {
          const body = { name: v.name, otherNames: v.otherNames, subjects: v.subjects.filter((r) => r.name.trim()).map(({ key: _, ...r }) => r), removed: removed.map((r) => r.id) }
          const { id } = await (k ? api('PUT', `/structure/classes/${k.id}`, body) : api('POST', `/structure/courses/${v.courseId}/classes`, body))
          toast(k ? 'Class saved' : `${v.name} added`)
          setSaved(v)
          onDone(id)
        })}>
        <Select label="Board or stream" blank="Choose a board" value={v.courseId} disabled={!!k} help={k && 'This cannot be changed after the class is made.'} onChange={(courseId) => set({ ...v, courseId })} options={boards.map((c) => ({ value: c.id, label: names(c) }))} />
        <div className="pair">
          <Text label="Class or grade" value={v.name} error={s.fields.name} placeholder="Class 5" onChange={(name) => set({ ...v, name })} />
          <Text label="Other names" value={v.otherNames} error={s.fields.otherNames} placeholder="Grade 5, 5th Standard" help="Put a comma between names." onChange={(otherNames) => set({ ...v, otherNames })} />
        </div>
        <fieldset className="group subject-rows"><legend>Subjects taught in this class</legend>
          <ol>{v.subjects.map((r, i) => (
            <li key={r.key}>
              <input aria-label={`Subject ${i + 1}`} aria-invalid={!!s.fields[`subjects.${i}.name`]} value={r.name} autoFocus={!r.id && i > 0} onChange={(e) => change(r.key, { name: e.target.value })} />
              <label><input type="checkbox" checked={r.elective} onChange={(e) => change(r.key, { elective: e.target.checked })} />Elective</label>
              <button type="button" className="icon" title="Delete" aria-label={`Delete ${r.name || `subject ${i + 1}`}`} onClick={() => set({ ...v, subjects: v.subjects.filter((x) => x.key !== r.key) })}><Trash2 /></button>
              {exams && <details className="subject-rules"><summary>Marks and passing<span>{ruleWords(r) || 'As usual'}</span></summary>
                <div>
                  <label className="tick"><input type="checkbox" checked={r.gradeOnly} onChange={(e) => change(r.key, { gradeOnly: e.target.checked })} />Show a grade only, and leave it out of the result</label>
                  <div className="pair">
                    <Text label="Part of one subject" placeholder="Science" value={r.partOf} help="Papers with the same name here pass or fail together." onChange={(partOf) => change(r.key, { partOf })} />
                    <Select label="To pass, count" value={r.passOn} onChange={(passOn) => change(r.key, { passOn })} options={PASS_ON} />
                    <Text label="Own pass mark (%)" inputMode="numeric" placeholder="Usual" value={String(r.pass ?? '')} error={s.fields[`subjects.${i}.pass`]} onChange={(x) => change(r.key, { pass: whole(x) })} />
                    <div className="pair">
                      <Text label="Theory marks" inputMode="numeric" placeholder="Usual" value={String(r.theoryMax ?? '')} error={s.fields[`subjects.${i}.theoryMax`]} onChange={(x) => change(r.key, { theoryMax: whole(x) })} />
                      <Text label="Internal marks" inputMode="numeric" placeholder="Usual" value={String(r.internalMax ?? '')} error={s.fields[`subjects.${i}.internalMax`]} onChange={(x) => change(r.key, { internalMax: whole(x) })} />
                    </div>
                  </div>
                </div>
              </details>}
            </li>
          ))}</ol>
          <p className="after"><button type="button" onClick={() => set({ ...v, subjects: [...v.subjects, blank()] })}><CirclePlus />Add subject</button></p>
          <p className="hint after">An elective is taken by some students only. {exams && 'Ready-made boards already have their rules under Marks and passing. Change them only if your board does. '}A new subject also goes to this class’s sections.</p>
        </fieldset>
        {removed.length > 0 && <p className="notice">When you save, {removed.map((r) => r.name).join(', ')} will also leave this class’s sections, with {removed.length === 1 ? 'its' : 'their'} teachers.</p>}
      </Form>
      {removing && <Confirm title={`Delete ${k.name}?`} action="Delete class" onClose={() => setRemoving(false)} onYes={async () => { await api('DELETE', `/structure/classes/${k.id}`); toast('Class deleted'); setSaved(v); go('/classes') }}>Its subjects go too. A class that has sections cannot be deleted.</Confirm>}
    </Frame>
  )
}
