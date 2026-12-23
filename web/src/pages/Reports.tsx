import { Printer } from 'lucide-react'
import { useState } from 'react'
import { Link, useParams, useSearchParams } from 'react-router'
import { api, day } from '../api'
import { Confirm, Dialog, Form, Page, Problem, Text, useLoad, useMe, useSave, useToast } from '../ui'
import { useSections } from './Students'

/** Everything on one printed report card. The server sends it complete, so an old card always looks as it did. */
export function ReportCard({ c }: { c: any }) {
  const s = c.student
  return (
    <article className="receipt card">
      <header><h2>{c.school.name}</h2><p>{[c.school.address, c.school.registration_no && `Registration ${c.school.registration_no}`].filter(Boolean).join(', ')}</p><h3>{c.title}, {s.year}</h3></header>
      <dl className="who">{[['Name', s.name], ['Section', s.section], ['Admission number', s.admissionNo], ['Date of birth', s.birthDate && day(s.birthDate)], ['Father', s.fatherName], ['Mother', s.motherName]].filter(([, v]) => v).map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
      <div className="scroll"><table><thead><tr><th>Subject</th>{c.columns.map((x: string) => <th key={x}>{x}</th>)}{c.showsMarks && <th>%</th>}<th>Grade</th></tr></thead>
        <tbody>{c.subjects.map((x: any) => <tr key={x.name}><th scope="row">{x.name}</th>{x.cells.map((v: string, i: number) => <td key={i}>{v}</td>)}{c.showsMarks && <td>{x.percent}</td>}<td><b>{x.grade || 'Excused'}</b>{x.note && <small className="under">{x.note}</small>}</td></tr>)}</tbody></table></div>
      <ul className="counts">{c.showsMarks && c.percent && <li>Overall <b>{c.percent}%</b></li>}{c.grade && <li>Grade <b>{c.grade}</b></li>}<li>Result <b>{c.result}</b></li>{c.rank && <li>Rank <b>{c.rank}</b> of {c.students}</li>}{c.attendance && <li>Attendance <b>{c.attendance.present}</b> of {c.attendance.held} days</li>}</ul>
      {c.showsRemark && <p>Remarks: {c.remark || '–'}</p>}
      <p className="hint">Grades: {c.grades.map((g: any) => `${g.name} ${g.range}`).join(', ')}.</p>
      <p className="signs"><span>Class teacher{c.classTeacher && `: ${c.classTeacher}`}</span><span>Principal</span><span>Parent</span></p>
    </article>
  )
}

export function Reports() {
  const [params, setParams] = useSearchParams()
  const { me } = useMe()
  // A teacher sees cards only for the section they lead.
  const sections = useSections('exams').filter((b) => me.access.exams !== 'own' || b.class_teacher_id === me.staffId)
  const exams = useLoad('/exams')
  const batch = params.get('batch') ?? sections[0]?.id
  const list = exams.data?.exams.filter((x: any) => x.batches.includes(batch)) ?? []
  const asked = params.get('exam')
  const exam = asked === 'year' || list.some((x: any) => x.id === asked) ? asked! : (list.at(-1)?.id ?? 'year')
  const query = `batch=${batch}${exam === 'year' ? '' : `&exam=${exam}`}`
  const { data: r, error, reload } = useLoad(batch && exams.data ? `/reports?${query}` : null)
  const [open, setOpen] = useState<any>()
  const [remark, setRemark] = useState<any>()
  const [asking, setAsking] = useState<'publish' | 'withdraw'>()
  const toast = useToast()
  const which = { batchId: batch, examId: exam === 'year' ? null : exam }
  const pick = (k: string, v: string) => setParams({ batch, exam, [k]: v }, { replace: true })
  const rest = r?.rows.some((x: any) => !x.publishedAt)
  const gaps = r?.rows.filter((x: any) => x.missing.length && !x.publishedAt).length
  return (
    <Page title="Report cards" note={r && (r.published ? 'Published. Parents can see these.' : 'Not published. Only staff can see these.')} action={r?.rows.length > 0 &&
      <div className="actions"><Link className="button" to={`/reports/print?${query}`}><Printer />Print all</Link>
        {r.canPublish && r.published && <button onClick={() => setAsking('withdraw')}>Take back</button>}
        {r.canPublish && rest && (<button className="main" disabled={gaps > 0} onClick={() => setAsking('publish')}>{r.published ? 'Publish the rest' : 'Publish'}</button>)}</div>}>
      <Problem error={exams.error} />
      {exams.data && !sections.length && <div className="empty"><p>Report cards are shown to the class teacher and the office. You do not lead a section this year.</p></div>}
      {sections.length > 0 && <div className="filters">
        <select aria-label="Section" value={batch} onChange={(e) => pick('batch', e.target.value)}>{sections.map((b) => <option key={b.id} value={b.id}>{b.standard} {b.name}</option>)}</select>
        <select aria-label="Exam" value={exam} onChange={(e) => pick('exam', e.target.value)}>{list.map((x: any) => <option key={x.id} value={x.id}>{x.name}</option>)}<option value="year">Whole year</option></select>
      </div>}
      <Problem error={error} />
      {gaps > 0 && <p className="notice">Marks are missing for {gaps} {gaps === 1 ? 'student' : 'students'}. Publish when they are all in.</p>}
      {r && <ul className="results">{r.rows.map((x: any) => (
        <li key={x.id}><b>{x.name}</b>
          <span>{x.missing.length && !x.publishedAt ? <em className="mark">Missing: {x.missing.slice(0, 2).join(', ')}{x.missing.length > 2 && ` and ${x.missing.length - 2} more`}</em> : <>{x.card.percent && `${x.card.percent}% `}<b>{x.card.grade}</b> {x.card.result}</>}</span>
          <span className="actions"><button className="quiet" onClick={() => setOpen(x)}>See card</button>{r.canRemark && !x.publishedAt && <button className="quiet" onClick={() => setRemark(x)}>{x.remark ? 'Change remark' : 'Add remark'}</button>}</span>
          {x.remark && <small>{x.remark}</small>}</li>
      ))}</ul>}
      {open && <Dialog title={open.name} onClose={() => setOpen(undefined)}><ReportCard c={open.card} /><footer><Link className="button" to={`/reports/print?${query}&student=${open.id}`}><Printer />Print</Link></footer></Dialog>}
      {remark && <Remark x={remark} which={which} onClose={() => setRemark(undefined)} onDone={() => { setRemark(undefined); void reload() }} />}
      {asking === 'publish' && <Confirm title="Publish report cards?" action="Publish" danger={false} onClose={() => setAsking(undefined)} onYes={async () => { const x = await api('POST', '/reports/publish', which); toast(`${x.published} report cards published`); setAsking(undefined); await reload() }}>Parents of {r.section} get an alert and can open their child’s card. Marks and remarks are then locked.</Confirm>}
      {asking === 'withdraw' && <TakeBack which={which} onClose={() => setAsking(undefined)} onDone={() => { setAsking(undefined); void reload() }} />}
    </Page>
  )
}

function Remark({ x, which, onClose, onDone }: { x: any; which: object; onClose: () => void; onDone: () => void }) {
  const [remark, set] = useState(x.remark)
  const s = useSave()
  return (
    <Dialog title={`Remark for ${x.name}`} onClose={onClose}>
      <Form busy={s.busy} error={s.error} save="Save remark" onSubmit={() => s.run(async () => { await api('PUT', '/reports/remark', { ...which, studentId: x.id, remark }); onDone() })}>
        <Text label="Remark" maxLength={300} value={remark} error={s.fields.remark} help="Printed on the report card." onChange={set} autoFocus />
      </Form>
    </Dialog>
  )
}

function TakeBack({ which, name, onClose, onDone }: { which: object; name?: string; onClose: () => void; onDone: () => void }) {
  const [reason, set] = useState('')
  const s = useSave()
  const toast = useToast()
  return (
    <Dialog title={name ? `Take back this card of ${name}?` : 'Take back report cards?'} onClose={onClose}>
      <Form busy={s.busy} error={s.error} save="Take back" onSubmit={() => s.run(async () => { await api('POST', '/reports/withdraw', { ...which, reason }); toast('Report cards taken back'); onDone() })}>
        <p>Parents stop seeing them, and marks can be corrected. Publish again when you are done.</p>
        <Text label="Reason" value={reason} error={s.fields.reason} onChange={set} />
      </Form>
    </Dialog>
  )
}

const Print = () => <button className="main" onClick={() => window.print()}><Printer />Print or save as PDF</button>

export function PrintReports() {
  const [params] = useSearchParams()
  const student = params.get('student')
  const { data, error } = useLoad(`/reports?batch=${params.get('batch')}${params.has('exam') ? `&exam=${params.get('exam')}` : ''}`)
  const rows = data?.rows.filter((x: any) => !student || x.id === student)
  return (
    <Page title="Report cards" note={rows && `${data.section}. ${rows.length} ${rows.length === 1 ? 'card' : 'cards'}, one on each page.`} action={rows && <Print />}>
      <Problem error={error} />
      {rows?.some((x: any) => !x.publishedAt) && <p className="notice unprinted">These are not published yet, so they can still change.</p>}
      {rows?.map((x: any) => <ReportCard key={x.id} c={x.card} />)}
    </Page>
  )
}

/** Published cards of one student, newest first. For staff, or for the parent with `mine`. */
export function CardList({ cards, onTakeBack }: { cards: any[]; onTakeBack?: (c: any) => void }) {
  const [picked, setPicked] = useState('')
  const c = cards.find((x) => x.id === picked) ?? cards[0]
  if (!c) return <div className="empty"><p>No report cards yet. They appear here when the school publishes them.</p></div>
  return <>
    <div className="filters">{cards.length > 1 && <select aria-label="Report card" value={c.id} onChange={(e) => setPicked(e.target.value)}>{cards.map((x) => <option key={x.id} value={x.id}>{x.data.title}, {x.data.student.year}</option>)}</select>}{onTakeBack && <button onClick={() => onTakeBack(c)}>Take back this card</button>}<Print /></div>
    <ReportCard c={c.data} />
  </>
}

export function StudentReports() {
  const { id } = useParams()
  const { data, error, reload } = useLoad(`/reports/students/${id}`)
  const { me } = useMe()
  const [back, setBack] = useState<any>()
  return (
    <Page title={data ? `${data.name}’s report cards` : 'Report cards'}><Problem error={error} />
      {data && <CardList cards={data.cards} onTakeBack={me.access.exams === 'edit' ? setBack : undefined} />}
      {back && <TakeBack name={data.name} which={{ batchId: back.batch_id, examId: back.exam_id, studentId: id }} onClose={() => setBack(undefined)} onDone={() => { setBack(undefined); void reload() }} />}
    </Page>
  )
}
