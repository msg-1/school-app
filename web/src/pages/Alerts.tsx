import { useEffect } from 'react'
import { useNavigate } from 'react-router'
import { api, moment } from '../api'
import { Page, Register, useLoad, useMe } from '../ui'

export function Alerts() {
  const { data, error } = useLoad<any[]>('/notifications')
  const { reload } = useMe()
  const go = useNavigate()
  // Opening the list counts as reading it. The rows keep their "New" mark until the next visit.
  useEffect(() => { if (data?.some((n) => !n.read_at)) void api('POST', '/notifications/read').then(reload, () => {}) }, [data, reload])
  return (
    <Page title="Alerts" note="The latest 50.">
      <Register rows={data} error={error} empty={<p>No alerts yet.</p>} onOpen={(n) => go(n.link)}>
        {(n) => <span>{!n.read_at && <em className="mark">New</em>} {n.body}<small className="under">{moment(n.created_at)}</small></span>}
      </Register>
    </Page>
  )
}
