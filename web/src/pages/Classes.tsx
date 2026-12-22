import { Pencil, Plus } from 'lucide-react'
import { useState } from 'react'
import { api } from '../api'
import { Confirm, Dialog, Form, Page, Problem, Text, useCan, useLoad, useSave, useToast } from '../ui'

type Target =
  | { do: 'add'; what: 'board' | 'class' | 'subject'; path: string; to?: string }
  | { do: 'change'; what: 'board' | 'class' | 'subject'; path: string; name: string; elective?: boolean; other?: string }

export function Classes() {
  const { data, error, reload } = useLoad('/structure')
  const [target, setTarget] = useState<Target>()
  const [ready, setReady] = useState(false)
  const can = useCan('school')
  const left = data?.templates.filter((t: any) => !t.added) ?? []
  const done = () => { setTarget(undefined); setReady(false); void reload() }
  const edit = (what: 'board' | 'class' | 'subject', path: string, x: any) =>
    can && <button className="icon" aria-label={`Change ${x.name}`} onClick={() => setTarget({ do: 'change', what, path: `/structure/${path}/${x.id}`, name: x.name, elective: x.is_elective, other: x.other_names })}><Pencil /></button>
  return (
    <Page title="Classes and subjects" note="Sections, timetables and tests take their subjects from here."
      action={can && <div className="actions">{left.length > 0 && <button onClick={() => setReady(true)}>Add CBSE classes</button>}<button className="main" onClick={() => setTarget({ do: 'add', what: 'board', path: '/structure/courses' })}><Plus />Add board</button></div>}>
      <Problem error={error} />
      {data && !data.courses.length && <div className="empty"><p>No classes yet. Start with the ready-made CBSE classes and change what you need, or add your own board.</p></div>}
      {data?.courses.map((c: any) => (
        <section key={c.id} className="board">
          <h2>{c.name}{edit('board', 'courses', c)}</h2>
          {c.classes.map((k: any) => (
            <div key={k.id} className="class">
              <div><h3>{k.name}{edit('class', 'classes', k)}</h3>{k.other_names && <small>{k.other_names}</small>}</div>
              <ul>
                {k.subjects.map((x: any) => {
                  const words = <>{x.name}{x.is_elective && <small> Elective</small>}</>
                  return <li key={x.id}>{can ? <button onClick={() => setTarget({ do: 'change', what: 'subject', path: `/structure/subjects/${x.id}`, name: x.name, elective: x.is_elective })}>{words}</button> : words}</li>
                })}
                {can && <li><button className="add" onClick={() => setTarget({ do: 'add', what: 'subject', path: `/structure/classes/${k.id}/subjects`, to: k.name })}>Add subject</button></li>}
              </ul>
            </div>
          ))}
          {can && <button className="add" onClick={() => setTarget({ do: 'add', what: 'class', path: `/structure/courses/${c.id}/classes`, to: c.name })}><Plus />Add class to {c.name}</button>}
        </section>
      ))}
      {target && <Edit key={target.path} target={target} onClose={() => setTarget(undefined)} onDone={done} />}
      {ready && <Ready left={left} onClose={() => setReady(false)} onDone={done} />}
    </Page>
  )
}

function Edit({ target, onClose, onDone }: { target: Target; onClose: () => void; onDone: () => void }) {
  const change = target.do === 'change'
  const [name, setName] = useState(change ? target.name : '')
  const [elective, setElective] = useState(change ? !!target.elective : false)
  const [other, setOther] = useState((change && target.other) || '')
  const [removing, setRemoving] = useState(false)
  const s = useSave()
  const toast = useToast()
  if (removing && change)
    return <Confirm title={`Remove ${target.name}?`} action={`Remove ${target.what}`} onClose={() => setRemoving(false)} onYes={async () => { await api('DELETE', target.path); toast(`${target.name} removed`); onDone() }}>
      {target.what === 'subject' ? 'It is also removed from this year’s sections, with its teachers.' : `You can remove a ${target.what} only when nothing uses it.`}
    </Confirm>
  return (
    <Dialog title={change ? `Change ${target.what}` : `Add ${target.what}${target.to ? ` to ${target.to}` : ''}`} onClose={onClose}>
      <Form busy={s.busy} error={s.error} save={change ? 'Save changes' : `Add ${target.what}`} extra={change && <button type="button" onClick={() => setRemoving(true)}>Remove</button>}
        onSubmit={() => s.run(async () => {
          await api(change ? 'PUT' : 'POST', target.path, target.what === 'subject' ? { name, elective } : target.what === 'class' ? { name, otherNames: other } : { name })
          toast(change ? 'Changes saved' : `${name} added`)
          onDone()
        })}>
        <Text label="Name" value={name} error={s.fields.name} onChange={setName} autoFocus />
        {target.what === 'class' && <Text label="Other names" value={other} error={s.fields.otherNames} help="What other schools and boards call it, such as Grade 5. Put a comma between names." onChange={setOther} />}
        {target.what === 'subject' && <label className="switch"><input type="checkbox" checked={elective} onChange={(e) => setElective(e.target.checked)} /><span><b>Elective</b><small>Only some students in the class take it.</small></span></label>}
      </Form>
    </Dialog>
  )
}

function Ready({ left, onClose, onDone }: { left: { key: string; name: string; classes: number }[]; onClose: () => void; onDone: () => void }) {
  const [keys, setKeys] = useState<string[]>([])
  const s = useSave()
  const toast = useToast()
  return (
    <Dialog title="Add CBSE classes" onClose={onClose}>
      <Form busy={s.busy} error={s.error} save="Add classes" onSubmit={() => s.run(async () => { await api('POST', '/structure/templates', { keys }); toast('Classes added'); onDone() })}>
        <p>Each comes with its classes and usual subjects. You can change all of it afterwards.</p>
        <fieldset className="checks one"><legend>Which does your school run?</legend>
          {left.map((t) => <label key={t.key}><input type="checkbox" checked={keys.includes(t.key)} onChange={(e) => setKeys(e.target.checked ? [...keys, t.key] : keys.filter((k) => k !== t.key))} />{t.name} ({t.classes} classes)</label>)}
          {s.fields.keys && <small className="bad">{s.fields.keys}</small>}
        </fieldset>
      </Form>
    </Dialog>
  )
}
