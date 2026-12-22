import { Plus } from 'lucide-react'
import { useState } from 'react'
import { api, day } from '../api'
import { Confirm, Dialog, Form, Page, Register, Text, useCan, useLoad, useSave, useToast } from '../ui'

type Holiday = { id: string; from_date: string; to_date: string; reason: string; days: number; added_by: string }

export function Holidays() {
  const { data, error, reload } = useLoad<Holiday[]>('/holidays')
  const [open, setOpen] = useState<Holiday | 'new'>()
  const can = useCan('holidays')
  return (
    <Page title="Holidays" note="Staff and parents see these dates." action={can && <button className="main" onClick={() => setOpen('new')}><Plus />Add holiday</button>}>
      <Register heads={['Holiday', 'Days', 'Length']} rows={data} error={error} empty={<p>No holidays yet.{can && ' Add the ones you already know for this year.'}</p>} onOpen={can ? setOpen : undefined}>
        {(h) => <><b>{h.reason}</b><span>{day(h.from_date)}{h.days > 1 && ` to ${day(h.to_date)}`}</span><span>{h.days} {h.days === 1 ? 'day' : 'days'}</span></>}
      </Register>
      {open && <Edit holiday={open === 'new' ? null : open} onClose={() => setOpen(undefined)} onDone={() => { setOpen(undefined); void reload() }} />}
    </Page>
  )
}

function Edit({ holiday, onClose, onDone }: { holiday: Holiday | null; onClose: () => void; onDone: () => void }) {
  const [v, set] = useState({ from: holiday?.from_date ?? '', to: holiday?.to_date ?? '', reason: holiday?.reason ?? '' })
  const [removing, setRemoving] = useState(false)
  const s = useSave()
  const toast = useToast()
  if (removing)
    return <Confirm title="Remove holiday?" action="Remove holiday" onClose={() => setRemoving(false)} onYes={async () => { await api('DELETE', `/holidays/${holiday!.id}`); toast('Holiday removed'); onDone() }}>{holiday!.reason} becomes a normal school day.</Confirm>
  return (
    <Dialog title={holiday ? 'Change holiday' : 'Add holiday'} onClose={onClose}>
      <Form busy={s.busy} error={s.error} save={holiday ? 'Save changes' : 'Add holiday'} extra={holiday && <button type="button" onClick={() => setRemoving(true)}>Remove</button>}
        onSubmit={() => s.run(async () => {
          const body = { ...v, to: v.to || v.from }
          await (holiday ? api('PUT', `/holidays/${holiday.id}`, body) : api('POST', '/holidays', body))
          toast(holiday ? 'Changes saved' : 'Holiday added')
          onDone()
        })}>
        <Text label="Reason" value={v.reason} error={s.fields.reason} onChange={(reason) => set({ ...v, reason })} />
        <div className="pair">
          <Text label="First day" type="date" value={v.from} error={s.fields.from} onChange={(from) => set({ ...v, from })} />
          <Text label="Last day" type="date" min={v.from} value={v.to} error={s.fields.to} help="Leave empty for one day." onChange={(to) => set({ ...v, to })} />
        </div>
      </Form>
    </Dialog>
  )
}
