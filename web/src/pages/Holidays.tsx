import { useState } from 'react'
import { api, day } from '../api'
import { Confirm, Entry, Form, Page, Problem, Search, type Sort, sorted, Text, Tools, useCan, useLoad, useSave, useToast } from '../ui'

type Holiday = { id: string; from_date: string; to_date: string; reason: string; days: number; added_by: string | null }
const length = (n: number) => `${n} ${n === 1 ? 'day' : 'days'}`

export function Holidays() {
  const { data, error, reload } = useLoad<Holiday[]>('/holidays')
  const [find, setFind] = useState('')
  const [sort, setSort] = useState<Sort>('new')
  // The box above the list adds a holiday, or changes this one.
  const [editing, setEditing] = useState<Holiday>()
  const [gone, setGone] = useState<Holiday>()
  // A new key empties the form.
  const [turn, setTurn] = useState(0)
  const can = useCan('holidays')
  const toast = useToast()
  const found = data?.filter((h) => `${h.reason} ${day(h.from_date)} ${day(h.to_date)}`.toLowerCase().includes(find.trim().toLowerCase()))
  const rows = sort === 'old' ? found && [...found].reverse() : sorted(found, sort, (h) => h.reason)
  const close = () => { setEditing(undefined); setTurn(turn + 1) }
  return (
    <Page title="Holidays" note="Staff and parents see these dates.">
      {can && <Edit key={`${editing?.id}/${turn}`} holiday={editing} onClose={close} onDone={() => { close(); void reload() }} />}
      <div className="filters"><Search label="Find a holiday or month" value={find} onChange={setFind} sorts={['new', 'old', 'az']} sort={sort} onSort={setSort} /></div>
      <Problem error={error} />
      {!data && !error && <p className="wait">Loading…</p>}
      {rows && !rows.length && <p className="faint">{data!.length ? 'No holiday matches.' : 'No holidays yet.'}</p>}
      <ul className="holidays">{rows?.map((h) => (
        <li key={h.id} className={editing?.id === h.id ? 'changed' : ''}>
          <div><h3>{h.reason}</h3>
            <p className="spread"><span>{day(h.from_date)}{h.days > 1 && ` to ${day(h.to_date)}`}</span><b>{length(h.days)}</b><small>Added by {h.added_by || 'former staff'}</small></p></div>
          {can && <span><Tools name={h.reason} onEdit={() => setEditing(h)} onDelete={() => setGone(h)} /></span>}
        </li>
      ))}</ul>
      {gone && <Confirm title={`Delete ${gone.reason}?`} action="Delete holiday" onClose={() => setGone(undefined)} onYes={async () => { await api('DELETE', `/holidays/${gone.id}`); toast('Holiday deleted'); setGone(undefined); if (editing?.id === gone.id) close(); await reload() }}>{gone.days > 1 ? 'These become normal school days.' : 'It becomes a normal school day.'}</Confirm>}
    </Page>
  )
}

function Edit({ holiday, onClose, onDone }: { holiday?: Holiday; onClose: () => void; onDone: () => void }) {
  const [v, set] = useState({ from: holiday?.from_date ?? '', to: holiday?.to_date ?? '', reason: holiday?.reason ?? '' })
  const s = useSave()
  const toast = useToast()
  const to = v.to || v.from
  return (
    <Entry title={holiday ? `Edit ${holiday.reason}` : 'Add holiday'} onClose={onClose}>
      <Form busy={s.busy} error={s.error} save={holiday ? 'Save changes' : 'Add holiday'}
        onSubmit={() => s.run(async () => {
          await (holiday ? api('PUT', `/holidays/${holiday.id}`, { ...v, to }) : api('POST', '/holidays', { ...v, to }))
          toast(holiday ? 'Changes saved' : 'Holiday added')
          onDone()
        })}>
        <div className="pair">
          <Text label="Reason" placeholder="Summer vacation" value={v.reason} error={s.fields.reason} onChange={(reason) => set({ ...v, reason })} autoFocus={!!holiday} />
          <Text label="Start date" type="date" value={v.from} error={s.fields.from} onChange={(from) => set({ ...v, from })} />
          <Text label="End date" type="date" min={v.from} value={v.to} error={s.fields.to} help={v.from && to >= v.from ? length((Date.parse(to) - Date.parse(v.from)) / 86_400_000 + 1) : 'Leave empty for one day.'} onChange={(to) => set({ ...v, to })} />
        </div>
      </Form>
    </Entry>
  )
}
