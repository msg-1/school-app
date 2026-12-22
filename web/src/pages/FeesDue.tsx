import { Bell, Download } from 'lucide-react'
import { useState } from 'react'
import { useNavigate } from 'react-router'
import { api, day } from '../api'
import { rupees } from '../money'
import { Confirm, Page, Register, Tabs, useCan, useLoad, useToast } from '../ui'

export function FeesDue() {
  const [batch, setBatch] = useState('')
  const [all, setAll] = useState(0)
  const [asking, setAsking] = useState(false)
  const query = new URLSearchParams({ ...(batch && { batch }), ...(all && { all: '1' }) })
  const sections = useLoad('/fees/sections')
  const { data, error } = useLoad<any[]>(`/fees/dues?${query}`)
  const can = useCan('fees')
  const toast = useToast()
  const go = useNavigate()
  const total = data?.reduce((n, r) => n + (all ? r.due_paise : r.overdue_paise), 0)
  const reachable = data?.filter((r) => !r.exited_on).length
  return (
    <Page title="Fees due" note={data && `${data.length} ${data.length === 1 ? 'student' : 'students'}, ${rupees(total!)}`} action={
      <div className="actions"><a className="button" href={`/api/fees/dues/export?${query}`} download><Download />Download list</a>
        {can && !all && !!reachable && <button className="main" onClick={() => setAsking(true)}><Bell />Remind parents</button>}</div>}>
      <Tabs label="Show" value={all} onChange={setAll} options={[{ value: 0, label: 'Past the due date' }, { value: 1, label: 'Everything still to pay' }]} />
      <div className="filters"><select aria-label="Section" value={batch} onChange={(e) => setBatch(e.target.value)}><option value="">All sections</option>{sections.data?.sections.map((s: any) => <option key={s.id} value={s.id}>{s.section}{s.status === 'future' && `, ${s.year}`}</option>)}</select></div>
      <Register heads={['Student', 'Section', 'Amount', 'Since']} rows={data} error={error} empty={<p>{all ? 'Everything is paid.' : 'Nobody is late with fees.'}</p>} onOpen={(r) => go(`/students/${r.id}/fees`)}>
        {(r) => <><b>{r.name}</b><span>{r.section ?? 'Has left'}</span><span><b>{rupees(all ? r.due_paise : r.overdue_paise)}</b></span><span>Since {day(r.since)}</span></>}
      </Register>
      {asking && <Confirm title="Remind parents?" action="Send reminders" danger={false} onClose={() => setAsking(false)} onYes={async () => {
        const r = await api('POST', '/fees/remind', { batchId: batch || null })
        toast(`${r.sent} reminded.${r.noLogin ? ` ${r.noLogin} have no parent login.` : ''}`)
        setAsking(false)
      }}>Parents of {reachable} {reachable === 1 ? 'student' : 'students'} get an alert in the app with the amount that is late. Each parent gets at most one a day.</Confirm>}
    </Page>
  )
}
