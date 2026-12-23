import { Printer } from 'lucide-react'
import { Link, useParams, useSearchParams } from 'react-router'
import { day, monthName, phoneText, ROLE_NAMES } from '../api'
import { inWords, MODES, rupees } from '../money'
import { Facts, Page, Problem, useLoad } from '../ui'

/** What the school paid this person, month by month. */
export function Payslips() {
  const { data, error } = useLoad<{ month: string; netPaise: number; paidOn: string }[]>('/payslips')
  return (
    <Page title="My payslips" note="Only you and the people who pay salaries can see these.">
      <Problem error={error} />
      {data && !data.length && <div className="empty"><p>No payslip yet. One appears here when the school records your salary.</p></div>}
      {data && data.length > 0 && <ul className="history">{data.map((p) => <li key={p.month}><Link to={`/payslips/${p.month}`}>{monthName(p.month)}</Link>: <b>{rupees(p.netPaise)}</b><small>Paid on {day(p.paidOn)}</small></li>)}</ul>}
    </Page>
  )
}

type Line = { name: string; amountPaise: number }
/** One payslip to print or save as a PDF. With `staff` in the address, the office looks at someone else's. */
export function Payslip() {
  const { month } = useParams()
  const [params] = useSearchParams()
  const staff = params.get('staff')
  const { data: p, error } = useLoad(staff ? `/accounts/payslips/${staff}?month=${month}` : `/payslips/${month}`)
  if (!p) return <Page title="Payslip"><Problem error={error} />{!error && <p className="wait">Loading…</p>}</Page>
  const sum = (list: Line[]) => list.reduce((n, l) => n + l.amountPaise, 0)
  const table = (title: string, list: Line[], total: string) => (
    <table className="money"><thead><tr><th>{title}</th><th>Amount</th></tr></thead>
      <tbody>{list.map((l) => <tr key={l.name}><th scope="row">{l.name}</th><td>{rupees(l.amountPaise)}</td></tr>)}</tbody>
      <tfoot><tr><th scope="row">{total}</th><td><b>{rupees(sum(list))}</b></td></tr></tfoot></table>
  )
  const { school } = p
  return (
    <Page title={`Payslip, ${monthName(p.month)}`} note={p.staff.name} action={<div className="actions"><Link className="button" to={staff ? '/accounts' : '/payslips'}>{staff ? 'Accounts' : 'All payslips'}</Link><button className="main" onClick={() => window.print()}><Printer />Print or save as PDF</button></div>}>
      <article className="receipt">
        <header><h2>{school.name}</h2><p>{[school.address, phoneText(school.phone) && `Phone ${phoneText(school.phone)}`, school.email, school.registration_no && `Registration ${school.registration_no}`].filter(Boolean).join(', ')}</p></header>
        <Facts rows={[['Payslip for', monthName(p.month)], ['Name', p.staff.name], ['Work', p.staff.roles.map((r: string) => ROLE_NAMES[r]).join(', ') || 'Staff'],
          ...(p.attendance && Object.values(p.attendance).some(Boolean) ? [['Attendance', `${p.attendance.present} days present, ${p.attendance.half} half days, ${p.attendance.leave} on leave, ${p.attendance.absent} absent`] as [string, string]] : []),
          ['Paid', p.payments.map((x: any) => `${rupees(x.amountPaise)} on ${day(x.paidOn)}, ${MODES[x.mode]}`).join('; ')]]} />
        {table('Earnings', p.earnings, 'Total earnings')}
        {p.deductions.length > 0 && table('Deductions', p.deductions, 'Total deductions')}
        <p className="take-home">Net pay: <b>{rupees(p.netPaise)}</b></p>
        <p>{inWords(p.netPaise)}.</p>
        <p className="hint">Made by computer, so it needs no signature.</p>
      </article>
    </Page>
  )
}
