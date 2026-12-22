import { Copy, Plus, X } from 'lucide-react'
import { useState } from 'react'
import { useNavigate, useParams } from 'react-router'
import { api, day } from '../api'
import { plan, rupees, toPaise, typed } from '../money'
import { Confirm, Dialog, Form, Page, Problem, Register, Select, Text, useCan, useLoad, useSave, useToast } from '../ui'

type Section = { id: string; section: string; year: string; year_id: string; status: string; starts_on: string; ends_on: string; students: number; items: number; charged_paise: number; due_paise: number; overdue_paise: number }
type Item = { id: string; name: string; applies: string; total_paise: number; instalments: { dueOn: string; amountPaise: number }[] }
const APPLIES: Record<string, string> = { all: 'Every student', new: 'New admissions only', chosen: 'Only students you pick' }

export function Fees() {
  const { data, error, reload } = useLoad<{ sections: Section[]; plan: string }>('/fees/sections')
  const [picked, setPicked] = useState('')
  const [adding, setAdding] = useState(false)
  const can = useCan('fees')
  const go = useNavigate()
  const years = [...new Map(data?.sections.map((s) => [s.year_id, s.year]))]
  const year = picked || years[0]?.[0]
  const rows = data?.sections.filter((s) => s.year_id === year)
  return (
    <Page title="Fee structures" note="What each section pays, and when." action={can && !!rows?.length && <button className="main" onClick={() => setAdding(true)}><Plus />Add fee</button>}>
      {years.length > 1 && <div className="filters"><select aria-label="Academic year" value={year} onChange={(e) => setPicked(e.target.value)}>{years.map(([id, name]) => <option key={id} value={id}>{name}</option>)}</select></div>}
      <Register heads={['Section', 'Students', 'Fees', 'Past due']} rows={rows} error={error} empty={<p>Create sections for this year first. Fees are set for each section.</p>} onOpen={(s) => go(`/fees/${s.id}`)}>
        {(s) => <><b>{s.section}</b><span>{s.students} {s.students === 1 ? 'student' : 'students'}</span>
          <span>{s.items ? `${s.items} ${s.items === 1 ? 'fee' : 'fees'}, ${rupees(s.charged_paise)}` : <em className="mark">No fees yet</em>}</span>
          <span>{s.overdue_paise > 0 && <em className="mark">{rupees(s.overdue_paise)}</em>}</span></>}
      </Register>
      {adding && <EditItem sections={rows!} usual={data!.plan} onClose={() => setAdding(false)} onDone={() => { setAdding(false); void reload() }} />}
    </Page>
  )
}

export function SectionFees() {
  const { batch } = useParams()
  const { data } = useLoad<{ section: Section }>(`/fees/items?batch=${batch}`)
  const s = data?.section
  return <Page title={s ? `Fees for ${s.section}` : 'Fees'} note={s && `${s.year}, ${s.students} ${s.students === 1 ? 'student' : 'students'}`}><SectionFeeList batch={batch!} /></Page>
}

/** What one section pays. Shown on its own page and inside the section. */
export function SectionFeeList({ batch }: { batch: string }) {
  const { data, error, reload } = useLoad<{ section: Section; items: Item[] }>(`/fees/items?batch=${batch}`)
  const all = useLoad<{ sections: Section[]; plan: string }>('/fees/sections')
  const [open, setOpen] = useState<Item | 'new'>()
  const [copying, setCopying] = useState(false)
  const can = useCan('fees')
  if (!data) return <><Problem error={error} />{!error && <p className="wait">Loading…</p>}</>
  const { section: s, items } = data
  const total = items.filter((i) => i.applies === 'all').reduce((n, i) => n + i.total_paise, 0)
  return (
    <>
      {items.length > 0 && <p>Each student pays <b>{rupees(total)}</b> a year{items.some((i) => i.applies !== 'all') && ', before fees that only some pay'}.</p>}
      {can && all.data && <p className="actions after"><button className="main" onClick={() => setOpen('new')}><Plus />Add fee</button>{items.length > 0 && <button onClick={() => setCopying(true)}><Copy />Copy to other sections</button>}</p>}
      {!items.length && <div className="empty"><p>No fees yet. {can && 'Add the first one, such as Tuition.'}</p></div>}
      {items.map((i) => (
        <section key={i.id}><h2>{i.name}</h2>
          <p><b>{rupees(i.total_paise)}</b> a year. {APPLIES[i.applies]}.</p>
          <div className="scroll"><table className="money"><thead><tr><th>Due on</th><th>Amount</th></tr></thead><tbody>{i.instalments.map((x) => <tr key={x.dueOn}><td>{day(x.dueOn)}</td><td>{rupees(x.amountPaise)}</td></tr>)}</tbody></table></div>
          {can && <p className="after"><button onClick={() => setOpen(i)}>Change</button></p>}
        </section>
      ))}
      {open && <EditItem sections={[s]} item={open === 'new' ? undefined : open} usual={all.data!.plan} onClose={() => setOpen(undefined)} onDone={() => { setOpen(undefined); void reload() }} />}
      {copying && <CopyTo from={s} sections={all.data!.sections.filter((x) => x.id !== s.id)} onClose={() => setCopying(false)} />}
    </>
  )
}

const PLANS = [{ value: 'monthly', label: 'Monthly' }, { value: 'quarterly', label: 'Quarterly' }, { value: 'term', label: 'Two terms' }, { value: 'yearly', label: 'Once a year' }]

function EditItem({ sections, item, usual, onClose, onDone }: { sections: Section[]; item?: Item; usual: string; onClose: () => void; onDone: () => void }) {
  const [v, set] = useState({ name: item?.name ?? '', applies: item?.applies ?? 'all', total: item ? typed(item.total_paise) : '', plan: item ? '' : usual })
  const [rows, setRows] = useState(item?.instalments.map((x) => ({ dueOn: x.dueOn, amount: typed(x.amountPaise) })) ?? [])
  const [ids, setIds] = useState(sections.length === 1 ? [sections[0]!.id] : [])
  const [removing, setRemoving] = useState(false)
  const s = useSave()
  const toast = useToast()
  const split = (x: typeof v) => {
    set(x)
    const total = toPaise(x.total)
    if (total > 0 && x.plan) setRows(plan(x.plan, total, sections[0]!.starts_on, sections[0]!.ends_on).map((r) => ({ dueOn: r.dueOn, amount: typed(r.amountPaise) })))
  }
  const change = (i: number, x: Partial<(typeof rows)[number]>) => setRows(rows.map((r, j) => (j === i ? { ...r, ...x } : r)))
  const sum = rows.reduce((n, r) => n + toPaise(r.amount), 0)
  const students = sections.filter((x) => ids.includes(x.id)).reduce((n, x) => n + x.students, 0)
  const rowError = Object.entries(s.fields).find(([k]) => k.startsWith('instalments'))?.[1] ?? s.fields.batchIds
  if (removing) return <Confirm title={`Remove ${item!.name}?`} action="Remove fee" onClose={() => setRemoving(false)} onYes={async () => { await api('DELETE', `/fees/items/${item!.id}`); toast('Fee removed'); onDone() }}>Students are no longer charged for it. Anything already paid or discounted stays on their account.</Confirm>
  return (
    <Dialog title={item ? `Change ${item.name}` : 'Add fee'} onClose={onClose}>
      <Form busy={s.busy} error={s.error} save={item ? 'Save fee' : 'Add fee'} extra={item && <button type="button" onClick={() => setRemoving(true)}>Remove</button>} onSubmit={() => s.run(async () => {
        const body = { name: v.name, applies: v.applies, instalments: rows.map((r) => ({ dueOn: r.dueOn, amountPaise: toPaise(r.amount) })) }
        await (item ? api('PUT', `/fees/items/${item.id}`, body) : api('POST', '/fees/items', { ...body, batchIds: ids }))
        toast(item ? 'Fee saved' : 'Fee added')
        onDone()
      })}>
        <div className="pair">
          <Text label="Name" placeholder="Tuition" value={v.name} error={s.fields.name} onChange={(name) => set({ ...v, name })} />
          <Select label="Who pays it" value={v.applies} onChange={(applies) => set({ ...v, applies })} options={Object.entries(APPLIES).map(([value, label]) => ({ value, label }))} />
          <Text label="Total for the year (₹)" inputMode="decimal" value={v.total} onChange={(total) => split({ ...v, total })} />
          <Select label="Paid" blank={item ? 'As below' : undefined} value={v.plan} onChange={(p) => split({ ...v, plan: p })} options={PLANS} />
        </div>
        {rows.length > 0 && <fieldset className="group"><legend>Due dates</legend>
          <ul className="dates">{rows.map((r, i) => (
            <li key={i}><input type="date" aria-label={`Due date ${i + 1}`} value={r.dueOn} onChange={(e) => change(i, { dueOn: e.target.value })} />
              <input aria-label={`Amount ${i + 1} in rupees`} inputMode="decimal" aria-invalid={!(toPaise(r.amount) > 0)} value={r.amount} onChange={(e) => change(i, { amount: e.target.value })} />
              <button type="button" className="icon" aria-label={`Remove due date ${i + 1}`} onClick={() => setRows(rows.filter((_, j) => j !== i))}><X /></button></li>
          ))}</ul>
          <button type="button" className="add" onClick={() => setRows([...rows, { dueOn: '', amount: '' }])}><Plus />Add due date</button>
          <p className="hint">Together {sum > 0 ? rupees(sum) : '–'} for each student.</p>
        </fieldset>}
        {sections.length > 1 && <fieldset className="checks"><legend>Sections</legend>
          <label><input type="checkbox" checked={ids.length === sections.length} onChange={(e) => setIds(e.target.checked ? sections.map((x) => x.id) : [])} /><b>All sections</b></label>
          {sections.map((x) => <label key={x.id}><input type="checkbox" checked={ids.includes(x.id)} onChange={(e) => setIds(e.target.checked ? [...ids, x.id] : ids.filter((y) => y !== x.id))} />{x.section}</label>)}
        </fieldset>}
        {sum > 0 && students > 0 && v.applies === 'all' && <p className="notice">{students} {students === 1 ? 'student' : 'students'}, up to {rupees(sum * students)} in all.{item && ' Instalments that are already part paid or discounted keep their old amount.'}</p>}
        {rowError && <p className="problem" role="alert">{rowError}</p>}
      </Form>
    </Dialog>
  )
}

function CopyTo({ from, sections, onClose }: { from: Section; sections: Section[]; onClose: () => void }) {
  const [ids, setIds] = useState<string[]>([])
  const s = useSave()
  const toast = useToast()
  return (
    <Dialog title={`Copy ${from.section}’s fees`} onClose={onClose}>
      <Form busy={s.busy} error={s.error} save="Copy fees" onSubmit={() => s.run(async () => { const r = await api('POST', '/fees/copy', { fromBatchId: from.id, toBatchIds: ids }); toast(r.added ? `${r.added} ${r.added === 1 ? 'fee' : 'fees'} added` : 'They already have all of these'); onClose() })}>
        <p>Fees with a name the section already has are skipped. For another year, the due dates move with it.</p>
        <fieldset className="checks"><legend>Copy to</legend>{sections.map((x) => <label key={x.id}><input type="checkbox" checked={ids.includes(x.id)} onChange={(e) => setIds(e.target.checked ? [...ids, x.id] : ids.filter((y) => y !== x.id))} />{x.section}{x.year !== from.year && `, ${x.year}`}</label>)}</fieldset>
        {s.fields.toBatchIds && <p className="problem" role="alert">{s.fields.toBatchIds}</p>}
      </Form>
    </Dialog>
  )
}
