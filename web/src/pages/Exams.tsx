import { useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router'
import { api } from '../api'
import { Alone, Confirm, Form, Page, Problem, Search, Side, type Sort, sorted, Split, Text, useCan, useLoad, useSave, useToast } from '../ui'
import { useSections } from './Students'

export function Exams() {
  const { id } = useParams()
  const { data, error, reload } = useLoad('/exams')
  const [find, setFind] = useState('')
  const [year, setYear] = useState('')
  const [sort, setSort] = useState<Sort>('new')
  const can = useCan('exams')
  const go = useNavigate()
  const years = [...new Set<string>(data?.exams.map((x: any) => x.year))]
  return (
    <Page title="Exams" note="Exams held at school. Enter their marks here, then publish report cards." action={<Link className="button" to="/reports">Report cards</Link>}>
      <Split id={id} base="/exams" all="All exams" add={can && data && 'Add new exam'} error={error} reload={reload}
        rows={sorted<any>(data?.exams.filter((x: any) => (!year || x.year === year) && x.name.toLowerCase().includes(find.trim().toLowerCase())), sort, (x) => x.name)}
        filters={<><Search label="Find an exam" value={find} onChange={setFind} sorts={['new', 'az', 'za']} sort={sort} onSort={setSort} />
          {years.length > 1 && <select aria-label="Academic year" value={year} onChange={(e) => setYear(e.target.value)}><option value="">All years</option>{years.map((y) => <option key={y}>{y}</option>)}</select>}</>}
        empty={data?.exams.length ? 'No exam matches.' : can ? 'No exams yet. Add one, such as Half-yearly.' : 'No exams for your subjects yet.'}
        item={(x: any) => ({ title: x.name, note: `${x.year}, ${x.batches.length} ${x.batches.length === 1 ? 'section' : 'sections'}`, mark: x.weight ? `${x.weight}% of the year` : undefined })}>
        {id === 'new' ? data && <Add start={data} onDone={() => go('/exams')} /> : <Exam />}
      </Split>
    </Page>
  )
}

function SectionPicks({ ids, onChange, error }: { ids: string[]; onChange: (ids: string[]) => void; error?: string }) {
  const sections = useSections('exams')
  return (
    <fieldset className="checks"><legend>Sections</legend>
      <label><input type="checkbox" checked={sections.length > 0 && ids.length === sections.length} onChange={(e) => onChange(e.target.checked ? sections.map((b) => b.id) : [])} /><b>All sections</b></label>
      {sections.map((b) => <label key={b.id}><input type="checkbox" checked={ids.includes(b.id)} onChange={(e) => onChange(e.target.checked ? [...ids, b.id] : ids.filter((x) => x !== b.id))} />{b.standard} {b.name}</label>)}
      {error && <small className="bad">{error}</small>}
    </fieldset>
  )
}

function Add({ start, onDone }: { start: any; onDone: () => void }) {
  const go = useNavigate()
  const [v, set] = useState({ name: '', weight: '0', theoryMax: String(start.theoryMax), internalMax: String(start.internalMax) })
  const [batchIds, setIds] = useState<string[]>([])
  const s = useSave()
  const toast = useToast()
  const box = (k: keyof typeof v, label: string, help?: string) => <Text label={label} help={help} inputMode={k === 'name' ? undefined : 'numeric'} value={v[k]} error={s.fields[k]} onChange={(x) => set({ ...v, [k]: x })} />
  return (
    <Alone title="Add exam" onClose={() => go('/exams')}>
      <Form busy={s.busy} error={s.error} save="Add exam" onSubmit={() => s.run(async () => { await api('POST', '/exams', { name: v.name, batchIds, weight: Number(v.weight || NaN), theoryMax: Number(v.theoryMax || NaN), internalMax: Number(v.internalMax || NaN) }); toast('Exam added'); onDone() })}>
        <div className="pair">{box('name', 'Name')}{box('weight', 'Share of the year’s result (%)', 'The exams of a section must add up to 100. Use 0 if it does not count.')}{box('theoryMax', 'Highest theory marks')}{box('internalMax', 'Highest internal marks')}</div>
        <SectionPicks ids={batchIds} onChange={setIds} error={s.fields.batchIds} />
        <p className="hint">Every subject of these sections gets a paper. A subject with its own split, such as 70 + 30, gets it when the total is the same. You can change or remove papers afterwards.</p>
      </Form>
    </Alone>
  )
}

function Exam() {
  const { id } = useParams()
  const { data: x, error, reload } = useLoad(`/exams/${id}`)
  const [open, setOpen] = useState<'edit' | 'sections'>()
  const [paper, setPaper] = useState<any>()
  const can = useCan('exams') && x?.status !== 'passed'
  if (!x) return <Page title="Exam"><Problem error={error} />{!error && <p className="wait">Loading…</p>}</Page>
  const groups = [...new Set<string>(x.papers.map((p: any) => p.batch_id))].map((batch) => [batch, x.papers.filter((p: any) => p.batch_id === batch)] as [string, any[]])
  const done = () => { setOpen(undefined); setPaper(undefined); void reload() }
  return (
    <Page title={x.name} note={`${x.year}. ${x.weight ? `${x.weight}% of the year’s result.` : 'Not counted in the year’s result.'}`}
      action={can && <div className="actions"><button onClick={() => setOpen('sections')}>Add sections</button><button onClick={() => setOpen('edit')}>Change exam</button></div>}>
      {groups.map(([batch, papers]) => (
        <section key={batch}><h2>{papers[0].section}</h2>
          {papers[0].is_published && <p className="notice">Report cards are published, so marks are locked.</p>}
          <ul className="scores">{papers.map((p) => (
            <li key={p.id}><Link to={`/exams/papers/${p.id}`}><b>{p.subject}</b><span>{p.teacher || 'No teacher'}</span>
              <span>{!p.students ? <span className="faint">Nobody takes it</span> : p.entered === p.students ? 'All marks in' : <em className="mark">{p.entered} of {p.students} marks in</em>}</span></Link>
              {can && !p.is_published && <button className="quiet" aria-label={`Change paper: ${p.subject}`} onClick={() => setPaper(p)}>{p.theory_max}{p.internal_max > 0 && ` + ${p.internal_max}`} marks</button>}</li>
          ))}</ul>
          <p className="after"><Link className="button" to={`/reports?batch=${batch}&exam=${x.id}`}>Report cards</Link></p>
        </section>
      ))}
      {open === 'edit' && <Edit x={x} onClose={() => setOpen(undefined)} onDone={done} />}
      {open === 'sections' && <AddSections x={x} onClose={() => setOpen(undefined)} onDone={done} />}
      {paper && <EditPaper p={paper} onClose={() => setPaper(undefined)} onDone={done} />}
    </Page>
  )
}

function Edit({ x, onClose, onDone }: { x: any; onClose: () => void; onDone: () => void }) {
  const [v, set] = useState({ name: x.name, weight: String(x.weight) })
  const [removing, setRemoving] = useState(false)
  const s = useSave()
  const toast = useToast()
  const go = useNavigate()
  if (removing) return <Confirm title={`Remove ${x.name}?`} action="Remove exam" onClose={() => setRemoving(false)} onYes={async () => { await api('DELETE', `/exams/${x.id}`); toast('Exam removed'); go('/exams') }}>This works only while no marks or remarks are entered.</Confirm>
  return (
    <Side title="Change exam" onClose={onClose}>
      <Form busy={s.busy} error={s.error} save="Save exam" extra={<button type="button" onClick={() => setRemoving(true)}>Remove</button>} onSubmit={() => s.run(async () => { await api('PUT', `/exams/${x.id}`, { name: v.name, weight: Number(v.weight || NaN) }); toast('Exam saved'); onDone() })}>
        <Text label="Name" value={v.name} error={s.fields.name} onChange={(name) => set({ ...v, name })} />
        <Text label="Share of the year’s result (%)" inputMode="numeric" value={v.weight} error={s.fields.weight} onChange={(weight) => set({ ...v, weight })} />
      </Form>
    </Side>
  )
}

function AddSections({ x, onClose, onDone }: { x: any; onClose: () => void; onDone: () => void }) {
  const [batchIds, setIds] = useState<string[]>([])
  const [v, set] = useState({ theoryMax: String(x.papers[0]?.theory_max ?? 80), internalMax: String(x.papers[0]?.internal_max ?? 20) })
  const s = useSave()
  const toast = useToast()
  return (
    <Side title={`Add sections to ${x.name}`} onClose={onClose}>
      <Form busy={s.busy} error={s.error} save="Add sections" onSubmit={() => s.run(async () => { const r = await api('POST', `/exams/${x.id}/sections`, { batchIds, theoryMax: Number(v.theoryMax || NaN), internalMax: Number(v.internalMax || NaN) }); toast(r.added ? `${r.added} papers added` : 'They already have every paper'); onDone() })}>
        <div className="pair"><Text label="Highest theory marks" inputMode="numeric" value={v.theoryMax} error={s.fields.theoryMax} onChange={(theoryMax) => set({ ...v, theoryMax })} /><Text label="Highest internal marks" inputMode="numeric" value={v.internalMax} error={s.fields.internalMax} onChange={(internalMax) => set({ ...v, internalMax })} /></div>
        <SectionPicks ids={batchIds} onChange={setIds} error={s.fields.batchIds ?? s.fields.weight} />
        <p className="hint">Papers a section already has stay as they are. Choose it again to add a subject it gained, or one you removed.</p>
      </Form>
    </Side>
  )
}

function EditPaper({ p, onClose, onDone }: { p: any; onClose: () => void; onDone: () => void }) {
  const [v, set] = useState({ theoryMax: String(p.theory_max), internalMax: String(p.internal_max) })
  const s = useSave()
  const toast = useToast()
  return (
    <Side title={`${p.subject}, ${p.section}`} onClose={onClose}>
      <Form busy={s.busy} error={s.error} save="Save paper" extra={!p.entered && <button type="button" onClick={() => s.run(async () => { await api('DELETE', `/exams/papers/${p.id}`); toast('Paper removed'); onDone() })}>No exam in this subject</button>}
        onSubmit={() => s.run(async () => { await api('PUT', `/exams/papers/${p.id}`, { theoryMax: Number(v.theoryMax || NaN), internalMax: Number(v.internalMax || NaN) }); toast('Paper saved'); onDone() })}>
        <div className="pair"><Text label="Highest theory marks" inputMode="numeric" value={v.theoryMax} error={s.fields.theoryMax} onChange={(theoryMax) => set({ ...v, theoryMax })} /><Text label="Highest internal marks" inputMode="numeric" value={v.internalMax} error={s.fields.internalMax} onChange={(internalMax) => set({ ...v, internalMax })} /></div>
      </Form>
    </Side>
  )
}
