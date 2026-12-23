import { useState } from 'react'
import { api, ApiError, moment } from '../api'
import { Page, Problem, Register, useLoad } from '../ui'

type Entry = { id: string; action: string; entity: string; entity_id: string; before: any; after: any; created_at: string; who: string; request_id: string }
const show = (v: unknown): string => (v === null || v === undefined || v === '' ? 'empty' : Array.isArray(v) ? v.map(show).join(', ') || 'none' : typeof v === 'object' ? Object.values(v).map(show).join(' ') : typeof v === 'boolean' ? (v ? 'yes' : 'no') : String(v))
const label = (k: string) => k.replaceAll('_', ' ').replace(/([A-Z])/g, ' $1').toLowerCase()

/** Only what actually changed. */
function Changes({ e }: { e: Entry }) {
  const before = e.before ?? {}, after = e.after ?? {}
  const keys = [...new Set([...Object.keys(before), ...Object.keys(after)])].filter((k) => k !== 'id' && show(before[k]) !== show(after[k]))
  return <>{keys.map((k, i) => <span key={k}>{i > 0 && '; '}{label(k)}: {k in before && (k in after ? <><s>{show(before[k])}</s> </> : show(before[k]))}{k in after && show(after[k])}</span>)}</>
}

export function Audit() {
  const first = useLoad<Entry[]>('/audit')
  const [older, setOlder] = useState<Entry[]>([])
  const [end, setEnd] = useState(false)
  const [error, setError] = useState<ApiError>()
  const rows = first.data && [...first.data, ...older]
  return (
    <Page title="Audit log" note="Who changed what. Nobody can edit or delete these entries.">
      <Register rows={rows} error={first.error} empty={<p>Nothing has been changed yet.</p>}>
        {(e) => <><b>{e.who} {e.action === 'undone' ? 'undid a change to' : e.action} {e.entity}{['setting', 'permission'].includes(e.entity) && ` ${label(e.entity_id)}`}</b><span className="wide"><Changes e={e} /></span><span>{moment(e.created_at)}</span></>}
      </Register>
      <Problem error={error} />
      {rows && !end && rows.length >= 50 && <button onClick={() => api<Entry[]>('GET', `/audit?before=${rows.at(-1)!.id}`).then((r) => { setOlder([...older, ...r]); setEnd(r.length < 50) }, setError)}>Show older entries</button>}
    </Page>
  )
}
