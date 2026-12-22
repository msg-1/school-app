import { Download } from 'lucide-react'
import { useState } from 'react'
import { useNavigate } from 'react-router'
import { addDays, api, day, monthName, today } from '../api'
import { MODES, newKey, rupees, toPaise, typed } from '../money'
import { Dialog, Form, Page, Problem, Select, Tabs, Text, useCan, useLoad, useSave, useToast } from '../ui'
import { MonthPicker } from './Attendance'
import { useSettled } from './Students'
import { CancelEntry } from './StudentFees'

const TABS = [['all', 'All'], ['payment', 'Received'], ['expense', 'Expenses'], ['salary', 'Salaries'], ['waived', 'Discounts and waivers']].map(([value, label]) => ({ value: value!, label: label! }))

export function Accounts() {
  const [month, setMonth] = useState(today().slice(0, 7))
  const [tab, setTab] = useState('all')
  const [open, setOpen] = useState<'receive' | 'expense' | 'salary'>()
  const [undo, setUndo] = useState<any>()
  const { data: a, error, reload } = useLoad(`/accounts?month=${month}`)
  const [can, fees] = [useCan('accounts'), useCan('fees')]
  const go = useNavigate()
  const rows = tab === 'waived' ? a?.reductions : a?.entries.filter((e: any) => tab === 'all' || e.kind === tab)
  const done = () => { setOpen(undefined); setUndo(undefined); void reload() }
  return (
    <Page title="Accounts" note={a && <>Balance now: <b>{rupees(a.balance)}</b></>} action={
      <div className="actions">{can && <button onClick={() => setOpen('expense')}>Add expense</button>}{can && <button onClick={() => setOpen('salary')}>Pay salary</button>}{fees && <button className="main" onClick={() => setOpen('receive')}>Receive payment</button>}</div>}>
      <div className="filters"><MonthPicker month={month} onChange={setMonth} /><a className="button" href={`/api/accounts/export?month=${month}`} download><Download />Download month</a></div>
      <Problem error={error} />
      {a && <>
        <ul className="counts"><li>Opening <b>{rupees(a.opening)}</b></li><li>Received <b>{rupees(a.received)}</b></li><li>Paid out <b>{rupees(a.paidOut)}</b></li><li>Closing <b>{rupees(a.closing)}</b></li></ul>
        <div className="after"><Tabs label="Show" value={tab} onChange={setTab} options={TABS} /></div>
        {tab === 'waived' && <p className="hint">These lower what students owe. They do not change the balance.</p>}
        {rows.length ? (
          <div className="scroll" tabIndex={0} role="region" aria-label="Entries"><table className="money ledger">
            <thead><tr><th>Date</th><th>Name</th><th>Details</th><th>{tab === 'waived' ? 'Amount' : 'In'}</th>{tab !== 'waived' && <th>Out</th>}<th>Entered by</th></tr></thead>
            <tbody>{rows.map((e: any) => (
              <tr key={e.id + e.is_reversal} className={e.is_reversed ? 'gone' : ''}>
                <td>{day(e.on_date)}</td><th scope="row">{e.who}</th>
                <td>{e.kind === 'payment' && !e.is_reversal ? <button className="quiet" onClick={() => go(`/receipts/${e.id}`)}>{e.what}</button> : tab === 'waived' ? `${e.kind === 'discount' ? 'Discount' : 'Waived'}. ${e.what}` : e.what}{e.mode && <small>{MODES[e.mode]}</small>}{e.is_reversed && !e.is_reversal && <small>Cancelled</small>}
                  {['expense', 'salary'].includes(e.kind) && !e.is_reversed && a.canApprove && <button className="quiet" onClick={() => setUndo(e)}>Cancel this</button>}</td>
                {tab === 'waived' ? <td>{rupees(e.amount)}</td> : <><td>{e.amount > 0 && rupees(e.amount)}</td><td>{e.amount < 0 && rupees(-e.amount)}</td></>}
                <td>{e.entered_by || 'Former staff'}</td>
              </tr>
            ))}</tbody></table></div>
        ) : <div className="empty"><p>Nothing in {monthName(month)}.</p></div>}
      </>}
      {open === 'receive' && <FindStudent onClose={() => setOpen(undefined)} />}
      {open === 'expense' && <Expense onClose={() => setOpen(undefined)} onDone={done} />}
      {open === 'salary' && <Salary onClose={() => setOpen(undefined)} onDone={done} />}
      {undo && <CancelEntry title="Cancel this entry?" path={`/accounts/expenses/${undo.id}/reverse`} onClose={() => setUndo(undefined)} onDone={done}>{rupees(-undo.amount)} to {undo.who} goes back into the balance today.</CancelEntry>}
    </Page>
  )
}

function FindStudent({ onClose }: { onClose: () => void }) {
  const [find, setFind] = useState('')
  const words = useSettled(find)
  const { data, error } = useLoad(words ? `/students?${new URLSearchParams({ find: words })}` : null)
  const go = useNavigate()
  return (
    <Dialog title="Receive payment" onClose={onClose}>
      <Text label="Which student?" type="search" placeholder="Name, admission number or phone" value={find} onChange={setFind} autoFocus />
      <Problem error={error} />
      <ul className="pick">{data?.rows.slice(0, 8).map((s: any) => <li key={s.id}><button onClick={() => go(`/students/${s.id}/fees`)}><b>{s.name}</b><small>{s.section ?? 'No section'}, {s.admission_no}</small></button></li>)}</ul>
      {data && !data.rows.length && <p>Nobody matches. Try a shorter name.</p>}
    </Dialog>
  )
}

function useEntry() {
  const [v, set] = useState({ amount: '', mode: 'cash', paidOn: today(), note: '' })
  const [requestKey] = useState(newKey)
  const s = useSave()
  const body = { amountPaise: toPaise(v.amount), mode: v.mode, paidOn: v.paidOn, note: v.note, requestKey }
  const fields = <>
    <div className="pair">
      <Text label="Amount (₹)" inputMode="decimal" value={v.amount} error={s.fields.amountPaise} onChange={(amount) => set({ ...v, amount })} />
      <Select label="Paid by" value={v.mode} onChange={(mode) => set({ ...v, mode })} options={Object.entries(MODES).map(([value, label]) => ({ value, label }))} />
      <Text label="Paid on" type="date" max={today()} value={v.paidOn} error={s.fields.paidOn} onChange={(paidOn) => set({ ...v, paidOn })} />
    </div>
    <Text label="Note" maxLength={200} help="Such as a bill number." value={v.note} onChange={(note) => set({ ...v, note })} />
  </>
  return { v, set, s, body, fields }
}

function Expense({ onClose, onDone }: { onClose: () => void; onDone: () => void }) {
  const e = useEntry()
  const [x, set] = useState({ category: '', paidTo: '' })
  const toast = useToast()
  return (
    <Dialog title="Add expense" onClose={onClose}>
      <Form busy={e.s.busy} error={e.s.error} save="Add expense" onSubmit={() => e.s.run(async () => { await api('POST', '/accounts/expenses', { ...e.body, ...x }); toast('Expense added'); onDone() })}>
        <div className="pair">
          <Text label="What for" list="kinds" value={x.category} error={e.s.fields.category} onChange={(category) => set({ ...x, category })} />
          <Text label="Paid to" value={x.paidTo} error={e.s.fields.paidTo} onChange={(paidTo) => set({ ...x, paidTo })} />
        </div>
        <datalist id="kinds">{['Electricity', 'Water', 'Rent', 'Repairs', 'Stationery', 'Fuel', 'Events', 'Refund'].map((k) => <option key={k} value={k} />)}</datalist>
        {e.fields}
      </Form>
    </Dialog>
  )
}

function Salary({ onClose, onDone }: { onClose: () => void; onDone: () => void }) {
  const e = useEntry()
  const now = today().slice(0, 7)
  const [month, setMonth] = useState(addDays(`${now}-01`, -1).slice(0, 7))
  const [staffId, setStaffId] = useState('')
  const list = useLoad<any[]>(`/accounts/salaries?month=${month}`)
  const p = list.data?.find((x) => x.id === staffId)
  const toast = useToast()
  return (
    <Dialog title="Pay salary" onClose={onClose}>
      <Form busy={e.s.busy} error={e.s.error} save="Pay salary" onSubmit={() => e.s.run(async () => { await api('POST', '/accounts/salaries', { ...e.body, staffId, month }); toast('Salary saved'); onDone() })}>
        <div className="pair">
          <Select label="Staff member" blank="Choose" value={staffId} error={e.s.fields.staffId} onChange={(id) => { setStaffId(id); e.set({ ...e.v, amount: typed(list.data?.find((x) => x.id === id)?.last_paise ?? 0) }) }} options={list.data?.map((x) => ({ value: x.id, label: `${x.name}${x.paid_paise ? ' (paid)' : ''}` })) ?? []} />
          <Text label="Salary for" type="month" max={now} value={month} error={e.s.fields.month} onChange={(m) => m && setMonth(m)} />
        </div>
        <Problem error={list.error} />
        {p && <p className="notice">{monthName(month)}: {p.present} days present, {p.half} half days, {p.absent} absent, {p.leave} on leave.{p.last_paise ? ` Last paid ${rupees(p.last_paise)}.` : ''}{p.paid_paise > 0 && <b> {rupees(p.paid_paise)} is already paid for this month.</b>}</p>}
        {e.fields}
      </Form>
    </Dialog>
  )
}
