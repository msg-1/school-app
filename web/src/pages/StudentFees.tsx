import { useEffect, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router'
import { api, day, today } from '../api'
import { allot, MODES, newKey, rupees, toPaise, typed } from '../money'
import { Dialog, Form, Page, Problem, Select, Tabs, Text, useCan, useLoad, useSave, useToast } from '../ui'

type Charge = { id: string; name: string; due_on: string; year: string; amount_paise: number; reduced_paise: number; paid_paise: number; due_paise: number; late_paise: number }

/** The whole account in five boxes. Parents see the same ones. */
export function Sums({ charges, due, overdue }: { charges: Charge[]; due: number; overdue: number }) {
  const sum = (k: 'amount_paise' | 'reduced_paise' | 'paid_paise') => charges.reduce((n, c) => n + c[k], 0)
  const [total, off, paid] = [sum('amount_paise'), sum('reduced_paise'), sum('paid_paise')]
  const box = (kind: string, label: string, amount: number, more?: string) => <li className={kind}><span>{label}</span><b>{rupees(amount)}</b>{more && <small>{more}</small>}</li>
  return <ul className="sums">{box('gross', 'Gross total', total)}{box('discount', 'Discount', off)}{box('net', 'Net payable', total - off)}{box('paid', 'Paid', paid)}{box(due ? 'left' : 'paid', 'Still to pay', due, overdue > 0 ? `${rupees(overdue)} is past its date` : due ? undefined : 'All settled')}</ul>
}

/** Every fee, with what was taken off, paid and left. Parents see the same list. */
export function ChargeList({ charges, now }: { charges: Charge[]; now: string }) {
  if (!charges.length) return <p className="faint">No fees yet.</p>
  return (
    <div className="scroll" tabIndex={0} role="region" aria-label="Fees"><table className="money wide-money">
      <thead><tr><th>Fee</th><th>Due on</th><th>Amount</th><th>Discount</th><th>Paid</th><th>Left</th></tr></thead>
      <tbody>{charges.map((c) => (
        <tr key={c.id}><th scope="row">{c.name}</th><td>{day(c.due_on)}</td><td>{rupees(c.amount_paise)}</td><td>{c.reduced_paise > 0 && rupees(c.reduced_paise)}</td><td>{c.paid_paise > 0 && rupees(c.paid_paise)}</td>
          <td>{c.due_paise === 0 ? <span className="yes">Paid</span> : c.due_on < now ? <em className="mark">{rupees(c.due_paise)}</em> : rupees(c.due_paise)}</td></tr>
      ))}</tbody></table></div>
  )
}

export function StudentFees() {
  const { id } = useParams()
  const { data: a } = useLoad(`/fees/students/${id}`)
  return <Page title={a ? `${a.name}’s fees` : 'Fees'} note={a && <Link to={`/students/${a.id}`}>{a.exitedOn ? 'Has left' : (a.section ?? 'No section yet')}, admission number {a.admissionNo}</Link>}><FeeAccount id={id!} /></Page>
}

/** What a student owes and paid. Shown on its own page and inside the student. */
export function FeeAccount({ id }: { id: string }) {
  const { data: a, error, reload } = useLoad(`/fees/students/${id}`)
  const [reducing, setReducing] = useState(false)
  const [undo, setUndo] = useState<any>()
  const can = useCan('fees')
  const s = useSave()
  if (!a) return <><Problem error={error} />{!error && <p className="wait">Loading…</p>}</>
  const open: Charge[] = a.charges.filter((c: Charge) => c.due_paise > 0)
  return (
    <>
      <Sums charges={a.charges} due={a.due} overdue={a.overdue} />
      {a.canApprove && open.length > 0 && <p className="actions after"><button onClick={() => setReducing(true)}>Discount or waive</button></p>}
      {can && open.length > 0 && <Receive key={a.payments.length + a.reductions.length} student={a.id} charges={open} late={a.late} />}
      <section><h2>Fees</h2><ChargeList charges={a.charges} now={a.today} /></section>
      {can && a.chosen.length > 0 && !a.exitedOn && (
        <section><h2>Optional fees</h2><Problem error={s.error} />
          {a.chosen.map((i: any) => <label key={i.id} className="switch"><input type="checkbox" checked={i.is_on} disabled={s.busy} onChange={(e) => s.run(async () => { await api('PUT', `/fees/students/${a.id}/items/${i.id}`, { on: e.target.checked }); await reload() })} /><span><b>{i.name}</b><small>{rupees(i.total_paise)} a year</small></span></label>)}
        </section>
      )}
      <section><h2>Payments</h2>
        {a.payments.length ? <ul className="history">{a.payments.map((p: any) => (
          <li key={p.id}><Link to={`/receipts/${p.id}`}>Receipt {p.receipt_no}</Link>: {p.reversed_on ? <s>{rupees(p.amount_paise)}</s> : <b>{rupees(p.amount_paise)}</b>}<small>{day(p.paid_on)}, {MODES[p.mode]}{p.reversed_on && `. Cancelled on ${day(p.reversed_on)}: ${p.reverse_reason}`}</small></li>
        ))}</ul> : <p className="faint">None yet.</p>}
      </section>
      {a.reductions.length > 0 && <section><h2>Discounts and waivers</h2>
        <ul className="history">{a.reductions.map((r: any) => (
          <li key={r.id}>{r.kind === 'discount' ? 'Discount' : 'Waived'}: {r.reversed_on ? <s>{rupees(r.amount_paise)}</s> : <b>{rupees(r.amount_paise)}</b>} on {r.name}, due {day(r.due_on)}
            <small>{r.reason}. {r.given_by || 'Former staff'}, {day(r.given_on)}{r.reversed_on && `. Cancelled on ${day(r.reversed_on)}: ${r.reverse_reason}`}</small>
            {a.canApprove && !r.reversed_on && <button className="quiet" onClick={() => setUndo(r)}>Cancel this</button>}</li>
        ))}</ul></section>}
      {reducing && <Reduce student={a.id} charges={open} max={a.maxDiscount} onClose={() => setReducing(false)} onDone={() => { setReducing(false); void reload() }} />}
      {undo && <CancelEntry title={undo.kind === 'discount' ? 'Cancel this discount?' : 'Cancel this waiver?'} path={`/fees/reductions/${undo.id}/reverse`} onClose={() => setUndo(undefined)} onDone={() => { setUndo(undefined); void reload() }}>{rupees(undo.amount_paise)} is owed again.</CancelEntry>}
    </>
  )
}

/** Money entries are never deleted. This records why one no longer counts. */
export function CancelEntry({ title, path, children, onClose, onDone }: { title: string; path: string; children: React.ReactNode; onClose: () => void; onDone: () => void }) {
  const [reason, setReason] = useState('')
  const s = useSave()
  const toast = useToast()
  return (
    <Dialog title={title} onClose={onClose}>
      <Form busy={s.busy} error={s.error} save="Cancel entry" cancel="Keep" onSubmit={() => s.run(async () => { await api('POST', path, { reason }); toast('Entry cancelled'); onDone() })}>
        <p>{children} The entry stays in the records, marked as cancelled.</p>
        <Text label="Reason" placeholder="Cheque bounced" value={reason} error={s.fields.reason} onChange={setReason} />
      </Form>
    </Dialog>
  )
}

function Receive({ student, charges, late }: { student: string; charges: Charge[]; late: any }) {
  const [parts, setParts] = useState<Record<string, number>>({})
  const [text, setText] = useState<Record<string, string>>({})
  const [amount, setAmount] = useState<string>()
  const [left, setLeft] = useState(0)
  const [noLate, setNoLate] = useState<string[]>([])
  const [v, set] = useState({ mode: 'cash', paidOn: today(), reference: '' })
  const [requestKey] = useState(newKey)
  const s = useSave()
  const go = useNavigate()
  // Late fees shown are as of today, so an earlier payment day leaves them to be waived or added by hand.
  const lateOn = v.paidOn === today() && late.lateFee !== 'none'
  const list = charges.map((c) => ({ ...c, late_paise: lateOn ? c.late_paise : 0 }))
  const lateFor = list.filter((c) => c.late_paise > 0 && parts[c.id]! > 0 && !noLate.includes(c.id))
  const total = Object.values(parts).reduce((n, x) => n + x, 0) + lateFor.reduce((n, c) => n + c.late_paise, 0)
  const fill = (t: string, skip = noLate) => {
    setAmount(t)
    setText({})
    const r = allot(toPaise(t) || 0, list, skip)
    setParts(r.parts)
    setLeft(r.left)
  }
  // Another day can change the late fees. The amount that was typed stays, and is shared out again.
  useEffect(() => { if (amount !== undefined) fill(amount) }, [v.paidOn])
  const bad = list.find((c) => text[c.id] !== undefined && text[c.id] !== '' && !(toPaise(text[c.id]!) <= c.due_paise))
  return (
    <section><h2>Receive payment</h2>
      <Form busy={s.busy} disabled={!total || left > 0 || !!bad} error={s.error} save={total ? `Receive ${rupees(total)}` : 'Receive payment'} onSubmit={() => s.run(async () => {
        const r = await api('POST', '/payments', { studentId: student, amountPaise: total, ...v, requestKey, parts: Object.entries(parts).filter(([, x]) => x > 0).map(([chargeId, amountPaise]) => ({ chargeId, amountPaise })), lateFor: lateFor.map((c) => c.id) })
        go(`/receipts/${r.id}?new=1`)
      })}>
        <div className="pair">
          <Text label="Amount received (₹)" inputMode="decimal" value={amount ?? typed(total)} error={left > 0 ? `${rupees(left)} more than can be used here.` : s.fields.amountPaise} help="Goes to the oldest fees first. Change the split below if needed." onChange={(t) => fill(t)} onBlur={() => !left && setAmount(undefined)} />
          <Select label="Paid by" value={v.mode} onChange={(mode) => set({ ...v, mode })} options={Object.entries(MODES).map(([value, label]) => ({ value, label }))} />
          <Text label="Paid on" type="date" max={today()} value={v.paidOn} error={s.fields.paidOn} onChange={(paidOn) => set({ ...v, paidOn })} />
          {v.mode !== 'cash' && <Text label={v.mode === 'cheque' ? 'Cheque number' : 'Reference number'} maxLength={80} value={v.reference} onChange={(reference) => set({ ...v, reference })} />}
        </div>
        <ul className="split">{list.map((c) => (
          <li key={c.id}><span>{c.name}<small>{rupees(c.due_paise)} due {day(c.due_on)}</small></span>
            <input inputMode="decimal" aria-label={`Amount for ${c.name}, due ${day(c.due_on)}`} aria-invalid={bad === c} placeholder="0" value={text[c.id] ?? typed(parts[c.id] ?? 0)}
              onChange={(e) => { setText({ ...text, [c.id]: e.target.value }); setParts({ ...parts, [c.id]: toPaise(e.target.value) || 0 }); setAmount(undefined); setLeft(0) }} />
            {c.late_paise > 0 && <label><input type="checkbox" checked={!noLate.includes(c.id)} onChange={(e) => { const skip = e.target.checked ? noLate.filter((x) => x !== c.id) : [...noLate, c.id]; setNoLate(skip); if (!Object.keys(text).length) fill(amount ?? typed(total), skip) }} />Add late fee, {rupees(c.late_paise)}</label>}</li>
        ))}</ul>
        {bad && <p className="problem" role="alert">Only {rupees(bad.due_paise)} is due for {bad.name}.</p>}
      </Form>
    </section>
  )
}

function Reduce({ student, charges, max, onClose, onDone }: { student: string; charges: Charge[]; max: number; onClose: () => void; onDone: () => void }) {
  const [kind, setKind] = useState<'discount' | 'waiver'>('discount')
  const [ids, setIds] = useState<string[]>([])
  const [v, set] = useState({ by: 'percent', value: '', reason: '' })
  const s = useSave()
  const toast = useToast()
  const due = charges.filter((c) => ids.includes(c.id)).reduce((n, c) => n + c.due_paise, 0)
  return (
    <Dialog title="Discount or waive" onClose={onClose}>
      <Tabs label="Type" value={kind} onChange={setKind} options={[{ value: 'discount', label: 'Discount' }, { value: 'waiver', label: 'Waive' }]} />
      <Form busy={s.busy} error={s.error} save={kind === 'discount' ? 'Give discount' : 'Waive'} onSubmit={() => s.run(async () => {
        const percent = kind === 'discount' && v.by === 'percent'
        await api('POST', `/fees/students/${student}/reductions`, { kind, chargeIds: ids, reason: v.reason, percent: percent ? Number(v.value) : null, amountPaise: percent ? null : toPaise(v.value) })
        toast(kind === 'discount' ? 'Discount given' : 'Fees waived')
        onDone()
      })}>
        <p>{kind === 'discount' ? `Up to ${max}% off each fee.` : 'The school gives up this money, such as for an RTE seat or when a student leaves.'}</p>
        <fieldset className="checks one"><legend>Which fees?</legend>
          <label><input type="checkbox" checked={ids.length === charges.length} onChange={(e) => setIds(e.target.checked ? charges.map((c) => c.id) : [])} /><b>All of them</b></label>
          {charges.map((c) => <label key={c.id}><input type="checkbox" checked={ids.includes(c.id)} onChange={(e) => setIds(e.target.checked ? [...ids, c.id] : ids.filter((x) => x !== c.id))} />{c.name}, due {day(c.due_on)}: {rupees(c.due_paise)}</label>)}
          {s.fields.chargeIds && <small className="bad">{s.fields.chargeIds}</small>}
        </fieldset>
        <div className="pair">
          {kind === 'discount' && <Select label="As" value={v.by} onChange={(by) => set({ ...v, by })} options={[{ value: 'percent', label: 'A percentage' }, { value: 'amount', label: 'An amount' }]} />}
          <Text label={kind === 'discount' && v.by === 'percent' ? 'Percentage' : 'Amount (₹)'} inputMode="decimal" value={v.value} error={s.fields.percent ?? s.fields.amountPaise} help={kind === 'waiver' && due ? `${rupees(due)} is due on these.` : undefined} onChange={(value) => set({ ...v, value })} />
        </div>
        <Text label="Reason" list="why" value={v.reason} error={s.fields.reason} onChange={(reason) => set({ ...v, reason })} />
        <datalist id="why">{['Brother or sister here', 'Staff child', 'Scholarship', 'Paid early', 'RTE seat', 'Financial hardship'].map((x) => <option key={x} value={x} />)}</datalist>
      </Form>
    </Dialog>
  )
}
