import { Bell, Download } from 'lucide-react'
import { useEffect, useState } from 'react'
import { useParams } from 'react-router'
import { api, day } from '../api'
import { rupees } from '../money'
import { Confirm, Page, Split, useCan, useLoad, useToast } from '../ui'
import { StudentFees } from './StudentFees'
import { Pager } from './Students'

export function FeesDue() {
  const { id } = useParams()
  const [batch, setBatch] = useState('')
  const [find, setFind] = useState('')
  const [page, setPage] = useState(1)
  const [all, setAll] = useState(0)
  const [asking, setAsking] = useState(false)
  const query = new URLSearchParams({ ...(batch && { batch }), ...(all && { all: '1' }) })
  const sections = useLoad('/fees/sections')
  const { data, error, reload } = useLoad<any[]>(`/fees/dues?${query}`)
  const can = useCan('fees')
  const toast = useToast()
  const found = data?.filter((r) => r.name.toLowerCase().includes(find.trim().toLowerCase()))
  useEffect(() => setPage(1), [find, batch, all])
  const rows = found?.slice((page - 1) * 50, page * 50)
  const total = data?.reduce((n, r) => n + (all ? r.due_paise : r.overdue_paise), 0)
  const reachable = data?.filter((r) => !r.exited_on).length
  return (
    <Page title="Fees due" note={data && `${data.length} ${data.length === 1 ? 'student' : 'students'}, ${rupees(total!)}`} action={
      <div className="actions"><a className="button" href={`/api/fees/dues/export?${query}`} download><Download />Download list</a>
        {can && !all && !!reachable && <button className="main" onClick={() => setAsking(true)}><Bell />Remind parents</button>}</div>}>
      <Split id={id} base="/fees-due" all="Everyone with fees due" rows={rows} error={error} reload={reload}
        filters={<>
          <input type="search" aria-label="Find a student" placeholder="Find a student" value={find} onChange={(e) => setFind(e.target.value)} />
          <select aria-label="Show" value={all} onChange={(e) => setAll(Number(e.target.value))}><option value={0}>Past the due date</option><option value={1}>Everything still to pay</option></select>
          <select aria-label="Section" value={batch} onChange={(e) => setBatch(e.target.value)}><option value="">All sections</option>{sections.data?.sections.map((s: any) => <option key={s.id} value={s.id}>{s.section}{s.status === 'future' && `, ${s.year}`}</option>)}</select>
        </>}
        empty={data?.length ? 'Nobody matches.' : all ? 'Everything is paid.' : 'Nobody is late with fees.'}
        item={(r) => ({ title: r.name, note: `${r.section ?? 'Has left'}, since ${day(r.since)}`, mark: rupees(all ? r.due_paise : r.overdue_paise) })}
        more={found && <Pager page={page} size={50} total={found.length} onPage={setPage} />}>
        <StudentFees />
      </Split>
      {asking && <Confirm title="Remind parents?" action="Send reminders" danger={false} onClose={() => setAsking(false)} onYes={async () => {
        const r = await api('POST', '/fees/remind', { batchId: batch || null })
        toast(`${r.sent} reminded.${r.noLogin ? ` ${r.noLogin} have no parent login.` : ''}`)
        setAsking(false)
      }}>Parents of {reachable} {reachable === 1 ? 'student' : 'students'} get an alert in the app with the amount that is late. Each parent gets at most one a day.</Confirm>}
    </Page>
  )
}
