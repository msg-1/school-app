import { ArrowRight, BookOpen, ChevronDown, ChevronRight, CirclePlus, Pencil, Plus } from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router'
import { api, count, names } from '../api'
import { Confirm, Form, Page, Problem, Side, Text, useCan, useLoad, useSave, useToast, useMe } from '../ui'

/** The whole school in one place: board, then class with its subjects, then section. */
export function Structure() {
  const s = useLoad('/structure')
  const { me } = useMe()
  const seesSections = me.access.batches !== 'none'
  const batches = useLoad<any[]>(seesSections ? '/batches' : null)
  const [find, setFind] = useState('')
  const [closed, setClosed] = useState<Set<string>>(new Set())
  const [board, setBoard] = useState<any>()
  const [can, makes] = [useCan('school'), useCan('batches')]
  const words = find.trim().toLowerCase()
  const has = (...x: string[]) => x.join(' ').toLowerCase().includes(words)
  const sectionsOf = (k: any) => batches.data?.filter((b) => b.standard_id === k.id && b.status !== 'passed') ?? []
  // A board that matches shows all its classes. Otherwise only the classes that match, by their name, a section or a subject.
  const boards = s.data?.courses.map((c: any) => ({ ...c, shown: has(names(c)) ? c.classes : c.classes.filter((k: any) => has(names(k), ...k.subjects.map((x: any) => x.name), ...sectionsOf(k).map((b) => `${b.standard} ${b.name}`))) })).filter((c: any) => c.shown.length || has(names(c)))
  const toggle = (id: string) => setClosed((old) => { const next = new Set(old); if (!next.delete(id)) next.add(id); return next })
  const isOpen = (id: string) => !!words || !closed.has(id)
  const opener = (id: string, label: React.ReactNode) => <button className="opener" aria-expanded={isOpen(id)} onClick={() => toggle(id)}>{isOpen(id) ? <ChevronDown /> : <ChevronRight />}{label}</button>
  return (
    <Page title="Academic structure" note="Your whole school in one place." action={(can || makes) && <div className="actions">
      {can && <Link className="button" to="/school/boards"><CirclePlus />Add board or stream</Link>}
      {can && <Link className="button" to="/classes/new"><BookOpen />Add class</Link>}
      {makes && <Link className="button main" to="/sections/new"><Plus />Add section</Link>}
    </div>}>
      <Problem error={s.error ?? batches.error} />
      <div className="explain">
        <p className="path"><b>Board / stream</b><ArrowRight aria-label="then" /><b>Class / grade</b><ArrowRight aria-label="then" /><b>Section / batch</b></p>
        <p>Choose Edit subjects on a class to change what it studies. Add a section to start attendance and fees.</p>
        <ol>
          <li><h3>Board / stream (course)</h3><p>A part of the school, such as <b>CBSE</b>, <b>State Board</b> or <b>Primary</b>. You set it up once.</p></li>
          <li><h3>Class / grade (standard)</h3><p>Belongs to a board, such as <b>Class 10</b> in Secondary. It holds the <b>subjects</b>, so you do not enter them again each year.</p></li>
          <li><h3>Section / batch</h3><p>Belongs to a class for one year, such as <b>Class 10 A, 2026-27</b>. It has the <b>students, teachers, attendance and fees</b>.</p></li>
        </ol>
        <p><b>How they link:</b> a board has many classes, and a class can have many sections, such as A, B or next year’s. A new section gets the subjects of its class by itself. At the end of the year, students move from one section to the next.</p>
      </div>
      <div className="filters structure-bar">
        <input type="search" aria-label="Find a board, class, section or subject" placeholder="Find a board, class, section or subject" value={find} onChange={(e) => setFind(e.target.value)} />
        <button onClick={() => setClosed(new Set())}><ChevronDown />Expand all</button>
        <button onClick={() => setClosed(new Set(s.data?.courses.flatMap((c: any) => [c.id, ...c.classes.map((k: any) => k.id)])))}><ChevronRight />Collapse all</button>
      </div>
      {s.data && !s.data.courses.length && <div className="empty"><p>Nothing here yet. {can && <Link to="/school/boards">Choose the boards your school runs</Link>}</p></div>}
      {s.data?.courses.length > 0 && !boards.length && <p className="faint">Nothing matches.</p>}
      <ul className="structure">{(batches.data || !seesSections) && boards?.map((c: any) => (
        <li key={c.id}>
          <div className="node">{opener(c.id, <b>{names(c)}</b>)}{c.last_year && <em className="mark">Stops after {c.last_year}</em>}<small>{count(c.classes.length, 'class', 'classes')}, {count(c.classes.reduce((n: number, k: any) => n + sectionsOf(k).length, 0), 'section')}</small>
            {can && <button className="icon" title="Edit" aria-label={`Edit ${c.name}`} onClick={() => setBoard(c)}><Pencil /></button>}</div>
          {isOpen(c.id) && <ul>{c.shown.map((k: any) => {
            const mine = sectionsOf(k)
            return (
              <li key={k.id}>
                <div className="node">{opener(k.id, <b>{names(k)}</b>)}<small>{count(mine.length, 'section')}, {count(k.subjects.length, 'subject')}</small>
                  {can && <Link to={`/classes/${k.id}`}>Edit subjects</Link>}{makes && <Link to={`/sections/new?class=${k.id}`}>Add section</Link>}</div>
                {isOpen(k.id) && <div className="inside">
                  <h4>Sections</h4>
                  {mine.length ? <p className="chips">{mine.map((b) => <Link key={b.id} to={`/sections/${b.id}`}>{b.standard} {b.name} ({b.year})<em className={b.status === 'current' ? 'yes' : 'mark'}>{b.status === 'current' ? 'Active' : 'Next year'}</em></Link>)}</p> : <p className="faint">No section yet.</p>}
                  <h4>Subjects</h4>
                  {k.subjects.length ? <p className="chips">{k.subjects.map((x: any) => <span key={x.id}>{x.name}{x.is_elective && <small>Elective</small>}</span>)}</p> : <p className="faint">No subjects yet.</p>}
                </div>}
              </li>
            )
          })}{!c.classes.length && <li className="faint">No classes yet. {can && <Link to={`/classes/new?board=${c.id}`}>Add one</Link>}</li>}</ul>}
        </li>
      ))}</ul>
      {board && <EditBoard key={board.id} board={board} onClose={() => setBoard(undefined)} onDone={() => { setBoard(undefined); void s.reload() }} />}
    </Page>
  )
}

function EditBoard({ board, onClose, onDone }: { board: any; onClose: () => void; onDone: () => void }) {
  const [v, set] = useState({ name: board.name as string, otherNames: board.other_names as string })
  const [removing, setRemoving] = useState(false)
  const s = useSave()
  const toast = useToast()
  return (
    <Side title={`Edit ${board.name}`} onClose={onClose}>
      <Form busy={s.busy} error={s.error} save="Save board" extra={<button type="button" onClick={() => setRemoving(true)}>Delete</button>} onSubmit={() => s.run(async () => { await api('PUT', `/structure/courses/${board.id}`, v); toast('Board saved'); onDone() })}>
        <Text label="Board or stream" value={v.name} error={s.fields.name} onChange={(name) => set({ ...v, name })} autoFocus />
        <Text label="Other names" value={v.otherNames} error={s.fields.otherNames} help="Put a comma between names." onChange={(otherNames) => set({ ...v, otherNames })} />
      </Form>
      {removing && <Confirm title={`Delete ${board.name}?`} action="Delete board" onClose={() => setRemoving(false)} onYes={async () => { await api('DELETE', `/structure/courses/${board.id}`); toast('Board deleted'); onDone() }}>A board can be deleted only when it has no classes. To stop it from next year, untick it in School settings.</Confirm>}
    </Side>
  )
}
