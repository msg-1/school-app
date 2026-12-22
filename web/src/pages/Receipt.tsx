import { Printer } from 'lucide-react'
import { useState } from 'react'
import { Link, useParams, useSearchParams } from 'react-router'
import { day, phoneText } from '../api'
import { inWords, MODES, rupees } from '../money'
import { Facts, Page, Problem, useLoad, useMe } from '../ui'
import { CancelEntry } from './StudentFees'

/** A receipt to print or save as a PDF. It shows the details as they were on the day of payment. */
export function Receipt({ mine }: { mine?: boolean }) {
  const { id } = useParams()
  const [params] = useSearchParams()
  const { me } = useMe()
  const { data: p, error, reload } = useLoad(mine ? `/my/${params.get('child') ?? me.children[0]!.id}/receipts/${id}` : `/payments/${id}`)
  const [cancelling, setCancelling] = useState(false)
  if (!p) return <Page title="Receipt"><Problem error={error} />{!error && <p className="wait">Loading…</p>}</Page>
  const { school, student, parts } = p.receipt
  return (
    <Page title={`Receipt ${p.receipt_no}`} note={params.has('new') ? 'Payment saved.' : undefined} action={
      <div className="actions">
        {!mine && <Link className="button" to={`/students/${p.student_id}/fees`}>{student.name}’s fees</Link>}
        <button className="main" onClick={() => window.print()}><Printer />Print or save as PDF</button>
      </div>}>
      <article className={p.reversed_on ? 'receipt cancelled' : 'receipt'}>
        <header><h2>{school.name}</h2><p>{[school.address, phoneText(school.phone) && `Phone ${phoneText(school.phone)}`, school.email, school.registration_no && `Registration ${school.registration_no}`].filter(Boolean).join(', ')}</p></header>
        {p.reversed_on && <p className="problem">Cancelled on {day(p.reversed_on)}: {p.reverse_reason}</p>}
        <Facts rows={[['Fee receipt', p.receipt_no], ['Date', day(p.paid_on)], ['Student', student.name], ['Admission number', student.admissionNo], ...(student.section ? [['Section', `${student.section}, ${student.year}`] as [string, string]] : []), ['Paid by', `${MODES[p.mode]}${p.reference ? `, ${p.reference}` : ''}`]]} />
        <table className="money"><thead><tr><th>Fee</th><th>Due on</th><th>Paid</th></tr></thead>
          <tbody>{parts.map((x: any, i: number) => <tr key={i}><th scope="row">{x.name}</th><td>{day(x.dueOn)}</td><td>{rupees(x.amountPaise)}</td></tr>)}</tbody>
          <tfoot><tr><th scope="row" colSpan={2}>Total</th><td><b>{rupees(p.amount_paise)}</b></td></tr></tfoot></table>
        <p>{inWords(p.amount_paise)}.</p>
        <p className="hint">Received by {p.received_by || 'the school office'}. Made by computer, so it needs no signature.</p>
      </article>
      {!mine && !p.reversed_on && p.canApprove && me.access.fees === 'edit' && <p className="after unprinted"><button onClick={() => setCancelling(true)}>Cancel this receipt</button></p>}
      {cancelling && <CancelEntry title={`Cancel receipt ${p.receipt_no}?`} path={`/payments/${p.id}/reverse`} onClose={() => setCancelling(false)} onDone={() => { setCancelling(false); void reload() }}>These fees are owed again, and the parent is told.</CancelEntry>}
    </Page>
  )
}
