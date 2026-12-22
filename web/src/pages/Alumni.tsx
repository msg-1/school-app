import { Plus } from 'lucide-react'
import { useState } from 'react'
import { useNavigate } from 'react-router'
import { api, day, phoneText } from '../api'
import { Dialog, Form, Page, Register, Text, useCan, useLoad, useSave, useToast } from '../ui'
import { Pager, useSettled } from './Students'

export function Alumni() {
  const [find, setFind] = useState('')
  const [page, setPage] = useState(1)
  const [adding, setAdding] = useState(false)
  const words = useSettled(find)
  const can = useCan('students')
  const go = useNavigate()
  const { data, error, reload } = useLoad(`/students?${new URLSearchParams({ state: 'past', find: words, page: String(page) })}`)
  return (
    <Page title="Alumni" note="Students who have left. Their records stay here." action={can && <button className="main" onClick={() => setAdding(true)}><Plus />Add past student</button>}>
      <div className="filters"><input type="search" aria-label="Find by name, admission number or phone" placeholder="Find by name, admission number or phone" value={find} onChange={(e) => { setFind(e.target.value); setPage(1) }} /></div>
      <Register heads={['Name', 'Admission number', 'Left on', 'Phone']} rows={data?.rows} error={error} after={(page - 1) * (data?.size ?? 0)} onOpen={(s) => go(`/students/${s.id}`)} empty={<p>{words ? 'Nobody matches. Try a shorter name.' : 'Nobody yet. Students appear here when you record their exit.'}</p>}>
        {(s: any) => <><b>{s.name}</b><span>{s.admission_no}</span><span>Left {day(s.exited_on)}</span><span>{phoneText(s.phone)}</span></>}
      </Register>
      {data && <Pager page={page} size={data.size} total={data.total} onPage={setPage} />}
      {adding && <Add onClose={() => setAdding(false)} onDone={() => { setAdding(false); void reload() }} />}
    </Page>
  )
}

function Add({ onClose, onDone }: { onClose: () => void; onDone: () => void }) {
  const [v, set] = useState<Record<string, string>>({})
  const s = useSave()
  const toast = useToast()
  const box = (k: string, label: string, more = {}) => <Text label={label} value={v[k] ?? ''} error={s.fields[k]} onChange={(x) => set({ ...v, [k]: x })} {...more} />
  return (
    <Dialog title="Add past student" onClose={onClose}>
      <Form busy={s.busy} error={s.error} save="Add past student" onSubmit={() => s.run(async () => { await api('POST', '/students/past', v); toast('Past student added'); onDone() })}>
        <p className="hint">For students who left before your school used this app.</p>
        <div className="pair">{box('firstName', 'First name')}{box('lastName', 'Last name')}{box('admissionNo', 'Admission number')}{box('phone', 'Phone', { type: 'tel' })}
          {box('joinedOn', 'Joined on', { type: 'date' })}{box('exitedOn', 'Left on', { type: 'date' })}{box('tcNo', 'TC number')}{box('exitReason', 'Reason')}</div>
      </Form>
    </Dialog>
  )
}
