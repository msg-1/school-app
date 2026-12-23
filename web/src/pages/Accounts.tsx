import { Download, Plus, X } from 'lucide-react'
import { useId, useState } from 'react'
import { Link, useNavigate } from 'react-router'
import { addDays, api, day, monthName, today } from '../api'
import { MODES, newKey, rupees, toPaise, typed } from '../money'
import { Dialog, Form, Page, Problem, Search, Select, Side, sorted, Tabs, Text, useCan, useLoad, useSave, useToast } from '../ui'
import { MonthPicker } from './Attendance'
import { Pager, useSettled } from './Students'
import { CancelEntry } from './StudentFees'

const TABS = [['all', 'All'], ['payment', 'Received'], ['expense', 'Expenses'], ['salary', 'Salaries'], ['waived', 'Discounts and waivers']].map(([value, label]) => ({ value: value!, label: label! }))

const MONEY = ['new', 'old', 'high', 'az'] as const
type MoneySort = (typeof MONEY)[number]

export function Accounts() {
  const [month, setMonth] = useState(today().slice(0, 7))
  const [tab, setTab] = useState('all')
  const [find, setFind] = useState('')
  const [sort, setSort] = useState<MoneySort>('new')
  const [open, setOpen] = useState<'received' | 'receive' | 'expense' | 'salary'>()
  const [undo, setUndo] = useState<any>()
  const { data: a, error, reload } = useLoad(`/accounts?month=${month}`)
  const [can, fees] = [useCan('accounts'), useCan('fees')]
  const go = useNavigate()
  const words = find.trim().toLowerCase()
  const match = (tab === 'waived' ? a?.reductions : a?.entries.filter((e: any) => tab === 'all' || e.kind === tab))?.filter((e: any) => !words || `${e.who} ${e.what} ${e.mode ?? ''}`.toLowerCase().includes(words)) ?? []
  const rows = sort === 'old' ? [...match].reverse() : sort === 'high' ? [...match].sort((x: any, y: any) => Math.abs(y.amount) - Math.abs(x.amount)) : sorted<any>(match, sort, (e) => e.who)!
  const done = () => { setOpen(undefined); setUndo(undefined); void reload() }
  const box = (kind: string, label: string, amount: number, note?: string) => <li className={kind}><span>{label}</span><b>{rupees(amount)}</b>{note && <small>{note}</small>}</li>
  return (
    <Page title="Accounts" note="Money received, money paid out, and what is left.">
      <Problem error={error} />
      {!a && !error && <p className="wait">Loading…</p>}
      {a && <>
        <section className="balance">
          <p><span>Current balance</span><b>{rupees(a.balance)}</b></p>
          <p>{a.start !== 0 && <>Started with <b>{rupees(a.start)}</b> + </>}Received <b className="yes">{rupees(a.toDate.received)}</b> − Expenses <b className="no">{rupees(a.toDate.expenses)}</b> − Salaries <b className="no">{rupees(a.toDate.salaries)}</b> <small className="under">Everything up to today</small></p>
          <p className="actions"><button onClick={() => setOpen('received')}>Payments received</button>{fees && <button className="main" onClick={() => setOpen('receive')}><Plus />Receive payment</button>}{can && <button className="main" onClick={() => setOpen('expense')}><Plus />Add expense</button>}{can && <button className="main" onClick={() => setOpen('salary')}><Plus />Pay salary</button>}</p>
        </section>
        <section><h2>{monthName(month)}</h2>
          <div className="filters"><MonthPicker month={month} onChange={setMonth} /><a className="button" href={`/api/accounts/export?month=${month}`} download><Download />Download month</a></div>
          <ul className="sums">{box('gross', 'Opening balance', a.opening)}{box('paid', 'Received', a.received)}{box('left', 'Expenses', a.expenses)}{box('net', 'Salaries', a.salaries)}{box('gross', 'Closing balance', a.closing)}</ul>
          <div className="filters after"><Tabs label="Show" value={tab} onChange={setTab} options={TABS} /><Search label="Find a name or detail" value={find} onChange={setFind} sorts={MONEY} sort={sort} onSort={setSort} /></div>
          {tab === 'salary' && <SalaryMonth month={month} />}
          {tab === 'waived' && <p className="hint">These lower what students owe. They do not change the balance.</p>}
          {rows.length ? (
            <div className="scroll" tabIndex={0} role="region" aria-label="Entries"><table className="money ledger">
              <thead><tr><th>Date</th><th>Name</th><th>Details</th><th>{tab === 'waived' ? 'Amount' : 'In'}</th>{tab !== 'waived' && <th>Out</th>}<th>Entered by</th></tr></thead>
              <tbody>{rows.map((e: any) => (
                <tr key={e.id + e.is_reversal} className={e.is_reversed ? 'gone' : ''}>
                  <td>{day(e.on_date)}</td><th scope="row">{e.who}</th>
                  <td>{e.kind === 'payment' && !e.is_reversal ? <button className="quiet" onClick={() => go(`/receipts/${e.id}`)}>{e.what}</button> : e.kind === 'salary' && e.staff_id && !e.is_reversed && !e.is_reversal ? <Link to={`/payslips/${e.salary_month}?staff=${e.staff_id}`}>{e.what}</Link> : tab === 'waived' ? `${e.kind === 'discount' ? 'Discount' : 'Waived'}. ${e.what}` : e.what}{e.mode && <small>{MODES[e.mode]}</small>}{e.is_reversed && !e.is_reversal && <small>Cancelled</small>}
                    {['expense', 'salary'].includes(e.kind) && !e.is_reversed && a.canApprove && <button className="quiet" onClick={() => setUndo(e)}>Cancel this</button>}</td>
                  {tab === 'waived' ? <td>{rupees(e.amount)}</td> : <><td className="yes">{e.amount > 0 && rupees(e.amount)}</td><td className="no">{e.amount < 0 && rupees(-e.amount)}</td></>}
                  <td>{e.entered_by || 'Former staff'}</td>
                </tr>
              ))}</tbody></table></div>
          ) : <div className="empty"><p>{words ? 'Nothing matches.' : `Nothing in ${monthName(month)}.`}</p></div>}
        </section>
      </>}
      {open === 'received' && <Received onClose={() => setOpen(undefined)} />}
      {open === 'receive' && <FindStudent onClose={() => setOpen(undefined)} />}
      {open === 'expense' && <Expense onClose={() => setOpen(undefined)} onDone={done} />}
      {open === 'salary' && <Salary onClose={() => setOpen(undefined)} onDone={done} />}
      {undo && <CancelEntry title="Cancel this entry?" path={`/accounts/expenses/${undo.id}/reverse`} onClose={() => setUndo(undefined)} onDone={done}>{rupees(-undo.amount)} to {undo.who} goes back into the balance today.</CancelEntry>}
    </Page>
  )
}

/** Who has been paid for a month, and the total. Salaries for a month are often paid in the next one. */
function SalaryMonth({ month }: { month: string }) {
  const { data } = useLoad<any[]>(`/accounts/salaries?month=${month}`)
  if (!data) return null
  const paid = data.filter((p) => p.paid_paise > 0)
  const waiting = data.filter((p) => !p.paid_paise).map((p) => p.name)
  const more = waiting.length - 10
  return <><p className="notice">Salaries for {monthName(month)}: <b>{rupees(paid.reduce((n, p) => n + p.paid_paise, 0))}</b> to {paid.length} of {data.length} staff.{waiting.length > 0 && ` Not paid yet: ${waiting.slice(0, 10).join(', ')}${more > 0 ? ` and ${more} more` : ''}.`}</p>
    {paid.length > 0 && <div className="chips after">{paid.map((p) => <Link key={p.id} to={`/payslips/${month}?staff=${p.id}`}>Payslip: {p.name}</Link>)}</div>}</>
}

/** Every fee payment of the school, with search. Each opens to show what it was for. */
function Received({ onClose }: { onClose: () => void }) {
  const [find, setFind] = useState('')
  const [sort, setSort] = useState<MoneySort>('new')
  const [page, setPage] = useState(1)
  const words = useSettled(find)
  const { data, error } = useLoad(`/accounts/payments?${new URLSearchParams({ find: words, page: String(page), sort })}`)
  return (
    <Dialog title="Payments received" wide onClose={onClose}>
      <div className="filters"><Search label="Student, admission number or receipt" value={find} onChange={(v) => { setFind(v); setPage(1) }} sorts={MONEY} sort={sort} onSort={(s) => { setSort(s); setPage(1) }} autoFocus /></div>
      <Problem error={error} />
      {!data && !error && <p className="wait">Loading…</p>}
      {data && <>
        <p><b className="yes">{rupees(data.amount)}</b> in {data.total} {data.total === 1 ? 'payment' : 'payments'}</p>
        <div className="payments">{data.rows.map((p: any) => (
          <details key={p.id}><summary><b>{p.student.name}</b><span>{p.student.section ?? 'No section'}</span><span>{day(p.paid_on)}</span><span>{MODES[p.mode]}</span><span>{p.reversed_on ? <s>{rupees(p.amount_paise)}</s> : <b className="yes">{rupees(p.amount_paise)}</b>}</span></summary>
            <ul>{p.parts.map((x: any, i: number) => <li key={i}><span>{x.name}, due {day(x.dueOn)}</span><b>{rupees(x.amountPaise)}</b></li>)}</ul>
            <p><Link to={`/receipts/${p.id}`}>Receipt {p.receipt_no}</Link>. Admission number {p.student.admissionNo}. {p.reference && `Reference ${p.reference}. `}Received by {p.received_by || 'former staff'}.{p.reversed_on && ` Cancelled on ${day(p.reversed_on)}: ${p.reverse_reason}.`}</p>
          </details>
        ))}</div>
        {!data.rows.length && <p className="faint">{words ? 'Nothing matches.' : 'No payments yet.'}</p>}
        <Pager page={page} size={data.size} total={data.total} onPage={setPage} />
      </>}
    </Dialog>
  )
}

function FindStudent({ onClose }: { onClose: () => void }) {
  const [find, setFind] = useState('')
  const words = useSettled(find)
  const { data, error } = useLoad(words ? `/students?${new URLSearchParams({ find: words })}` : null)
  const go = useNavigate()
  return (
    <Side title="Receive payment" onClose={onClose}>
      <Text label="Which student?" type="search" placeholder="Name, admission number or phone" value={find} onChange={setFind} autoFocus />
      <Problem error={error} />
      <ul className="pick">{data?.rows.slice(0, 8).map((s: any) => <li key={s.id}><button onClick={() => go(`/fees-due/${s.id}`)}><b>{s.name}</b><small>{s.section ?? 'No section'}, {s.admission_no}</small></button></li>)}</ul>
      {data && !data.rows.length && <p>Nobody matches. Try a shorter name.</p>}
    </Side>
  )
}

const KINDS = ['Maintenance', 'Utilities', 'Supplies', 'Transport', 'Events', 'Rent', 'Refund']

function useEntry(net?: number | null) {
  const [v, set] = useState({ amount: '', mode: 'cash', paidOn: today(), note: '' })
  const [requestKey] = useState(newKey)
  const s = useSave()
  const body = { amountPaise: net ?? toPaise(v.amount), mode: v.mode, paidOn: v.paidOn, note: v.note, requestKey }
  const fields = <>
    <div className="pair">
      {net == null ? <Text label="Amount (₹)" inputMode="decimal" value={v.amount} error={s.fields.amountPaise} onChange={(amount) => set({ ...v, amount })} />
        : <Text label="Amount (₹)" readOnly value={net > 0 ? typed(net) : ''} error={s.fields.amountPaise} help="Earnings less deductions" onChange={() => {}} />}
      <Select label="Paid by" value={v.mode} onChange={(mode) => set({ ...v, mode })} options={Object.entries(MODES).map(([value, label]) => ({ value, label }))} />
      <Text label="Paid on" type="date" max={today()} value={v.paidOn} error={s.fields.paidOn} onChange={(paidOn) => set({ ...v, paidOn })} />
    </div>
    <Text label="Note" maxLength={200} help="Such as a bill number." value={v.note} onChange={(note) => set({ ...v, note })} />
  </>
  return { v, set, s, body, fields }
}

function Expense({ onClose, onDone }: { onClose: () => void; onDone: () => void }) {
  const e = useEntry()
  const [x, set] = useState({ kind: '', other: '', paidTo: '' })
  const toast = useToast()
  return (
    <Side title="Add expense" onClose={onClose}>
      <Form busy={e.s.busy} error={e.s.error} save="Add expense" onSubmit={() => e.s.run(async () => { await api('POST', '/accounts/expenses', { ...e.body, paidTo: x.paidTo, category: x.kind === 'Other' ? x.other : x.kind }); toast('Expense added'); onDone() })}>
        <div className="pair">
          <Select label="What for" blank="Choose" value={x.kind} error={x.kind === 'Other' ? undefined : e.s.fields.category} onChange={(kind) => set({ ...x, kind })} options={[...KINDS, 'Other'].map((k) => ({ value: k, label: k }))} />
          {x.kind === 'Other' && <Text label="What was it?" value={x.other} error={e.s.fields.category} onChange={(other) => set({ ...x, other })} />}
          <Text label="Paid to" value={x.paidTo} error={e.s.fields.paidTo} onChange={(paidTo) => set({ ...x, paidTo })} />
        </div>
        {e.fields}
      </Form>
    </Side>
  )
}

type Part = { name: string; amount: string }
const EARNINGS = ['Basic pay', 'House rent allowance', 'Travel allowance', 'Dearness allowance', 'Special allowance', 'Bonus']
const DEDUCTIONS = ['Provident fund', 'ESI', 'Professional tax', 'Income tax (TDS)', 'Leave without pay', 'Salary advance']
const sum = (list: Part[]) => list.reduce((n, p) => n + (p.amount.trim() ? toPaise(p.amount) : 0), 0)

/** Rows of a name and an amount. An empty row is left out. */
function PartRows({ title, add, names, rows, onChange }: { title: string; add: string; names: string[]; rows: Part[]; onChange: (rows: Part[]) => void }) {
  const id = useId()
  const change = (i: number, x: Partial<Part>) => onChange(rows.map((r, j) => (i === j ? { ...r, ...x } : r)))
  return (
    <fieldset className="parts"><legend>{title}</legend>
      <datalist id={id}>{names.map((n) => <option key={n} value={n} />)}</datalist>
      {rows.map((r, i) => <div key={i}>
        <input aria-label={`${title}, name ${i + 1}`} placeholder={names[i] ?? 'Name'} list={id} maxLength={40} value={r.name} onChange={(e) => change(i, { name: e.target.value })} />
        <input aria-label={`${title}, amount ${i + 1} (₹)`} placeholder="₹" inputMode="decimal" value={r.amount} aria-invalid={!!r.amount.trim() && Number.isNaN(toPaise(r.amount))} onChange={(e) => change(i, { amount: e.target.value })} />
        <button type="button" className="icon" aria-label={`Remove ${r.name || 'this row'}`} onClick={() => onChange(rows.filter((_, j) => j !== i))}><X /></button>
      </div>)}
      {rows.length < 12 && <button type="button" className="quiet" onClick={() => onChange([...rows, { name: '', amount: '' }])}>{add}</button>}
    </fieldset>
  )
}

function Salary({ onClose, onDone }: { onClose: () => void; onDone: () => void }) {
  const [parts, setParts] = useState<{ earnings: Part[]; deductions: Part[] } | null>(null)
  const e = useEntry(parts && sum(parts.earnings) - sum(parts.deductions))
  const clean = (list: Part[]) => list.filter((p) => p.name.trim() || p.amount.trim()).map((p) => ({ name: p.name, amountPaise: toPaise(p.amount) }))
  const back = (list: { name: string; amountPaise: number }[]) => list.map((p) => ({ name: p.name, amount: typed(p.amountPaise) }))
  const choose = (x?: any) => {
    e.set({ ...e.v, amount: typed(x?.last_paise ?? 0) })
    setParts(x?.last_parts ? { earnings: back(x.last_parts.earnings), deductions: back(x.last_parts.deductions) } : null)
  }
  const now = today().slice(0, 7)
  const [month, setMonth] = useState(addDays(`${now}-01`, -1).slice(0, 7))
  const [staffId, setStaffId] = useState('')
  const list = useLoad<any[]>(`/accounts/salaries?month=${month}`)
  const p = list.data?.find((x) => x.id === staffId)
  const toast = useToast()
  return (
    <Side title="Pay salary" onClose={onClose}>
      <Form busy={e.s.busy} error={e.s.error} save="Pay salary" onSubmit={() => e.s.run(async () => { await api('POST', '/accounts/salaries', { ...e.body, staffId, month, parts: parts && { earnings: clean(parts.earnings), deductions: clean(parts.deductions) } }); toast('Salary saved. The payslip is ready'); onDone() })}>
        <div className="pair">
          <Select label="Staff member" blank="Choose" value={staffId} error={e.s.fields.staffId} onChange={(id) => { setStaffId(id); choose(list.data?.find((x) => x.id === id)) }} options={list.data?.map((x) => ({ value: x.id, label: `${x.name}${x.paid_paise ? ' (paid)' : ''}` })) ?? []} />
          <Text label="Salary for" type="month" max={now} value={month} error={e.s.fields.month} onChange={(m) => m && setMonth(m)} />
        </div>
        <Problem error={list.error} />
        {p && <p className="notice">{monthName(month)}: {p.present} days present, {p.half} half days, {p.absent} absent, {p.leave} on leave.{p.last_paise ? ` Last paid ${rupees(p.last_paise)}.` : ''}{p.paid_paise > 0 && <b> {rupees(p.paid_paise)} is already paid for this month.</b>}</p>}
        <div className="checks one"><label><input type="checkbox" checked={!!parts} onChange={(x) => setParts(x.target.checked ? { earnings: [{ name: 'Basic pay', amount: e.v.amount }], deductions: [] } : null)} />Show allowances and deductions on the payslip</label></div>
        {parts && <><PartRows title="Earnings" add="Add earning" names={EARNINGS} rows={parts.earnings} onChange={(earnings) => setParts({ ...parts, earnings })} />
          <PartRows title="Deductions" add="Add deduction" names={DEDUCTIONS} rows={parts.deductions} onChange={(deductions) => setParts({ ...parts, deductions })} /></>}
        {e.fields}
      </Form>
    </Side>
  )
}
