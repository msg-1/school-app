import { Copy, Pencil, Plus, Trash2, X } from 'lucide-react'
import { useState } from 'react'
import { useNavigate, useParams } from 'react-router'
import { api, day } from '../api'
import { plan, rupees, toPaise, typed } from '../money'
import { Alone, Confirm, Form, Page, Problem, Search, Select, Side, type Sort, sorted, Split, Text, useCan, useLoad, useSave, useToast } from '../ui'

type Section = { id: string; section: string; course_names: string; other_names: string; year: string; year_id: string; status: string; starts_on: string; ends_on: string; students: number; items: number; charged_paise: number; due_paise: number; overdue_paise: number }
type Item = { id: string; name: string; applies: string; total_paise: number; instalments: { dueOn: string; amountPaise: number }[] }
const APPLIES: Record<string, string> = { all: 'Every student', new: 'New admissions only', chosen: 'Only students you pick' }

export function Fees() {
  const { id } = useParams()
  const { data, error, reload } = useLoad<{ sections: Section[]; plan: string }>('/fees/sections')
  const [picked, setPicked] = useState('')
  const [find, setFind] = useState('')
  const [show, setShow] = useState('')
  const [sort, setSort] = useState<Sort>('class')
  const can = useCan('fees')
  const go = useNavigate()
  const years = [...new Map(data?.sections.map((s) => [s.year_id, s.year]))]
  const year = picked || data?.sections.find((s) => s.id === id)?.year_id || years[0]?.[0]
  const all = data?.sections.filter((s) => s.year_id === year)
  const rows = sorted(all?.filter((s) => `${s.section} ${s.course_names} ${s.other_names}`.toLowerCase().includes(find.trim().toLowerCase()) && (!show || (show === 'none' ? !s.items : s.overdue_paise > 0))), sort, (s) => s.section)
  return (
    <Page title="Fee structures" note="What each section pays, and when.">
      <Split id={id} base="/fees" all="All sections" add={can && !!all?.length && 'Add fee to many sections'} rows={rows} error={error} reload={reload}
        filters={<>
          <Search label="Find a section or board" value={find} onChange={setFind} sorts={['class', 'az', 'za']} sort={sort} onSort={setSort} />
          <select aria-label="Show" value={show} onChange={(e) => setShow(e.target.value)}><option value="">All sections</option><option value="none">No fees yet</option><option value="late">With fees past due</option></select>
          {years.length > 1 && <select aria-label="Academic year" value={year} onChange={(e) => setPicked(e.target.value)}>{years.map(([v, name]) => <option key={v} value={v}>{name}</option>)}</select>}
        </>}
        empty={all?.length ? 'No section matches.' : 'Create sections for this year first. Fees are set for each section.'}
        item={(s) => ({ title: s.section, group: sort === 'class' && s.course_names, note: s.items ? `${s.items} ${s.items === 1 ? 'fee' : 'fees'}, ${s.students} ${s.students === 1 ? 'student' : 'students'}` : undefined, mark: !s.items ? 'No fees yet' : s.overdue_paise > 0 && `${rupees(s.overdue_paise)} late` })}>
        {id === 'new' ? all && <EditItem frame={Alone} sections={all} usual={data!.plan} onClose={() => go('/fees')} onDone={() => go('/fees')} /> : <SectionFees />}
      </Split>
    </Page>
  )
}

function SectionFees() {
  const { id } = useParams()
  const { data, error } = useLoad<{ section: Section }>(`/fees/items?batch=${id}`)
  const s = data?.section
  return <Page title={s ? `Fees for ${s.section}` : 'Fees'} note={s && `${s.year}, ${s.students} ${s.students === 1 ? 'student' : 'students'}`}>{error ? <Problem error={error} /> : <SectionFeeList batch={id!} />}</Page>
}

/** What one section pays. Shown on its own page and inside the section. */
export function SectionFeeList({ batch }: { batch: string }) {
  const { data, error, reload } = useLoad<{ section: Section; items: Item[] }>(`/fees/items?batch=${batch}`)
  const all = useLoad<{ sections: Section[]; plan: string }>('/fees/sections')
  const [open, setOpen] = useState<Item | 'new'>()
  const [copying, setCopying] = useState(false)
  const [removing, setRemoving] = useState<Item>()
  const toast = useToast()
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
          {can && <p className="actions after"><button aria-label={`Edit ${i.name}`} onClick={() => setOpen(i)}><Pencil />Edit</button><button aria-label={`Delete ${i.name}`} onClick={() => setRemoving(i)}><Trash2 />Delete</button></p>}
        </section>
      ))}
      {removing && <RemoveItem item={removing} onClose={() => setRemoving(undefined)} onDone={() => { toast('Fee removed'); setRemoving(undefined); void reload() }} />}
      {open && <EditItem key={open === 'new' ? 'new' : open.id} sections={[s]} item={open === 'new' ? undefined : open} usual={all.data!.plan} onClose={() => setOpen(undefined)} onDone={() => { setOpen(undefined); void reload() }} />}
      {copying && <CopyTo from={s} sections={all.data!.sections.filter((x) => x.id !== s.id)} onClose={() => setCopying(false)} />}
    </>
  )
}

const PLANS = [{ value: 'monthly', label: 'Monthly' }, { value: 'quarterly', label: 'Quarterly' }, { value: 'term', label: 'Two terms' }, { value: 'yearly', label: 'Once a year' }]

const RemoveItem = ({ item, onClose, onDone }: { item: Item; onClose: () => void; onDone: () => void }) => (
  <Confirm title={`Delete ${item.name}?`} action="Delete fee" onClose={onClose} onYes={async () => { await api('DELETE', `/fees/items/${item.id}`); onDone() }}>Students are no longer charged for it. Anything already paid or discounted stays on their account.</Confirm>
)

function EditItem({ sections, item, usual, frame: Frame = Side, onClose, onDone }: { frame?: typeof Side; sections: Section[]; item?: Item; usual: string; onClose: () => void; onDone: () => void }) {
  const [v, set] = useState({ name: item?.name ?? '', applies: item?.applies ?? 'all', total: item ? typed(item.total_paise) : '', plan: item ? '' : usual })
  const [rows, setRows] = useState(item?.instalments.map((x) => ({ dueOn: x.dueOn, amount: typed(x.amountPaise) })) ?? [])
  const [ids, setIds] = useState(sections.length === 1 ? [sections[0]!.id] : [])
  const s = useSave()
  const toast = useToast()
  const split = (x: typeof v) => {
    set(x)
    const total = toPaise(x.total)
    // The same days, each with its share of the new total.
    if (total > 0 && !x.plan && item && total !== item.total_paise) {
      let left = total
      setRows(item.instalments.map((r, i, all) => { const a = i === all.length - 1 ? left : Math.round((total * r.amountPaise) / item.total_paise / 100) * 100; left -= a; return { dueOn: r.dueOn, amount: typed(a) } }))
    }
    if (total > 0 && x.plan) setRows(plan(x.plan, total, sections[0]!.starts_on, sections[0]!.ends_on).map((r) => ({ dueOn: r.dueOn, amount: typed(r.amountPaise) })))
  }
  const change = (i: number, x: Partial<(typeof rows)[number]>) => setRows(rows.map((r, j) => (j === i ? { ...r, ...x } : r)))
  const sum = rows.reduce((n, r) => n + toPaise(r.amount), 0)
  const students = sections.filter((x) => ids.includes(x.id)).reduce((n, x) => n + x.students, 0)
  const rowError = Object.entries(s.fields).find(([k]) => k.startsWith('instalments'))?.[1] ?? s.fields.batchIds
  return (
    <Frame title={item ? `Change ${item.name}` : 'Add fee'} onClose={onClose}>
      <Form busy={s.busy} error={s.error} save={item ? 'Save fee' : 'Add fee'} onSubmit={() => s.run(async () => {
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
    </Frame>
  )
}

function CopyTo({ from, sections, onClose }: { from: Section; sections: Section[]; onClose: () => void }) {
  const [ids, setIds] = useState<string[]>([])
  const s = useSave()
  const toast = useToast()
  return (
    <Side title={`Copy ${from.section}’s fees`} onClose={onClose}>
      <Form busy={s.busy} error={s.error} save="Copy fees" onSubmit={() => s.run(async () => { const r = await api('POST', '/fees/copy', { fromBatchId: from.id, toBatchIds: ids }); toast(r.added ? `${r.added} ${r.added === 1 ? 'fee' : 'fees'} added` : 'They already have all of these'); onClose() })}>
        <p>Fees with a name the section already has are skipped. For another year, the due dates move with it.</p>
        <fieldset className="checks"><legend>Copy to</legend>{sections.map((x) => <label key={x.id}><input type="checkbox" checked={ids.includes(x.id)} onChange={(e) => setIds(e.target.checked ? [...ids, x.id] : ids.filter((y) => y !== x.id))} />{x.section}{x.year !== from.year && `, ${x.year}`}</label>)}</fieldset>
        {s.fields.toBatchIds && <p className="problem" role="alert">{s.fields.toBatchIds}</p>}
      </Form>
    </Side>
  )
}
