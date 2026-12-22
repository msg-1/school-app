import { useState } from 'react'
import { useNavigate, useParams } from 'react-router'
import { api, day } from '../api'
import { Alone, Form, Search, Split, Page, Text, useCan, useLoad, useSave, useToast } from '../ui'
import { Student } from './Student'
import { Pager, useSettled } from './Students'

export function Alumni() {
  const { id } = useParams()
  const [find, setFind] = useState('')
  const [page, setPage] = useState(1)
  const [sort, setSort] = useState<'new' | 'az' | 'za'>('new')
  const words = useSettled(find)
  const can = useCan('students')
  const go = useNavigate()
  const { data, error, reload } = useLoad(`/students?${new URLSearchParams({ state: 'past', find: words, page: String(page), sort: sort === 'new' ? 'recent' : sort })}`)
  return (
    <Page title="Alumni" note="Students who have left. Their records stay here.">
      <Split id={id} base="/alumni" all="All alumni" add={can && 'Add past student'} rows={data?.rows} error={error} reload={reload}
        filters={<Search label="Name, number or phone" value={find} onChange={(v) => { setFind(v); setPage(1) }} sorts={['new', 'az', 'za']} sort={sort} onSort={(s) => { setSort(s); setPage(1) }} />}
        empty={words ? 'Nobody matches. Try a shorter name.' : 'Nobody yet. Students appear here when you record their exit.'}
        item={(s: any) => ({ title: s.name, note: `Left ${day(s.exited_on)}` })}
        more={data && <Pager page={page} size={data.size} total={data.total} onPage={setPage} />}>
        {id === 'new' ? can && <Add onDone={() => go('/alumni')} /> : <Student id={id!} />}
      </Split>
    </Page>
  )
}

function Add({ onDone }: { onDone: () => void }) {
  const go = useNavigate()
  const [v, set] = useState<Record<string, string>>({})
  const s = useSave()
  const toast = useToast()
  const box = (k: string, label: string, more = {}) => <Text label={label} value={v[k] ?? ''} error={s.fields[k]} onChange={(x) => set({ ...v, [k]: x })} {...more} />
  return (
    <Alone title="Add past student" onClose={() => go('/alumni')}>
      <Form busy={s.busy} error={s.error} save="Add past student" onSubmit={() => s.run(async () => { await api('POST', '/students/past', v); toast('Past student added'); onDone() })}>
        <p className="hint">For students who left before your school used this app. Everyone else comes here by themselves when you record their exit.</p>
        <div className="pair">{box('firstName', 'First name')}{box('lastName', 'Last name')}{box('admissionNo', 'Admission number')}{box('phone', 'Phone', { type: 'tel' })}{box('email', 'Email', { type: 'email' })}{box('address', 'Address')}
          {box('joinedOn', 'Joined on', { type: 'date' })}{box('exitedOn', 'Left on', { type: 'date' })}{box('tcNo', 'TC number')}{box('exitReason', 'Reason')}</div>
      </Form>
    </Alone>
  )
}
