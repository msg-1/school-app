import { ChevronDown, Mic } from 'lucide-react'
import { type ReactNode, useEffect, useState } from 'react'
import type { ApiError } from '../api'
import { Field, Form, Select, useUnsaved } from '../ui'

export type FormField = { key: string; label: string; group: string; options?: string[]; digits?: number; date?: boolean; private?: boolean; required: boolean }
type Values = Record<string, string>

const Recogniser = (window as any).SpeechRecognition ?? (window as any).webkitSpeechRecognition

/** Fills a box by speaking. Shown only where the browser can do it. */
function Speak({ label, onText }: { label: string; onText: (t: string) => void }) {
  const [on, setOn] = useState<any>()
  useEffect(() => () => on?.abort(), [on])
  if (!Recogniser) return null
  const start = () => {
    const r = new Recogniser()
    r.lang = 'en-IN'
    r.onresult = (e: any) => onText(e.results[0][0].transcript.trim())
    r.onend = () => setOn(undefined)
    r.start()
    setOn(r)
  }
  return <button type="button" className={on ? 'icon on' : 'icon'} aria-pressed={!!on} aria-label={`Speak: ${label}`} title="Speak" onClick={() => (on ? on.stop() : start())}><Mic /></button>
}

/** One admission field of any kind. */
export function Detail({ f, value, error, onChange }: { f: FormField; value: string; error?: string; onChange: (v: string) => void }) {
  const label = f.required ? `${f.label} *` : f.label
  if (f.options) return <Select label={label} blank="" value={value} error={error} onChange={onChange} options={f.options.map((o) => ({ value: o, label: o }))} />
  const speaks = !f.date && !f.digits && !f.private && f.key !== 'email'
  return (
    <Field label={label} error={error}>
      {(p) => (
        <span className="speaks">
          <input {...p} type={f.date ? 'date' : f.key === 'phone' ? 'tel' : f.key === 'email' ? 'email' : 'text'} inputMode={f.digits ? 'numeric' : undefined} maxLength={f.digits} value={value} onChange={(e) => onChange(e.target.value)} />
          {speaks && <Speak label={f.label} onText={onChange} />}
        </span>
      )}
    </Field>
  )
}

/** Fields under their group headings. */
export function Details({ fields, values, errors, onChange }: { fields: FormField[]; values: Values; errors: Values; onChange: (key: string, v: string) => void }) {
  return [...new Set(fields.map((f) => f.group))].map((g) => (
    <fieldset key={g} className="group"><legend>{g}</legend>
      <div className="pair">{fields.filter((f) => f.group === g).map((f) => <Detail key={f.key} f={f} value={values[f.key] ?? ''} error={errors[f.key]} onChange={(v) => onChange(f.key, v)} />)}</div>
    </fieldset>
  ))
}

const basic = (key: string, label: string, group: string, more: Partial<FormField> = {}): FormField => ({ key, label, group, required: false, ...more })
const BASICS = [
  basic('firstName', 'First name', 'Student', { required: true }), basic('lastName', 'Last name', 'Student'),
  basic('admissionNo', 'Admission number', 'Student', { required: true }), basic('joinedOn', 'Joining date', 'Student', { required: true, date: true }),
  basic('phone', 'Parent’s phone', 'Contact', { required: true }), basic('email', 'Email', 'Contact'), basic('address', 'Address', 'Contact'),
]
export const BASIC_KEYS = BASICS.map((f) => f.key)

/** The whole admission form, used for admitting and for changing. */
export function StudentForm({ fields, start, busy, error, save, children, extra, brief, onSave }: {
  /** Shows what must be filled in, and keeps the rest closed. */
  brief?: boolean
  fields: FormField[]; start: Values; busy: boolean; error: ApiError | null; save: string; children?: ReactNode; extra?: ReactNode; onSave: (body: Values & { details: any }) => void
}) {
  const [v, set] = useState<Values>(start)
  const [first] = useState(start)
  useUnsaved(Object.keys(v).some((k) => (v[k] ?? '') !== (first[k] ?? '')))
  const all = [...BASICS, ...fields]
  const later = (f: FormField) => !!brief && !f.required && f.key !== 'lastName'
  const change = (k: string, x: string) => set((old) => ({ ...old, [k]: x }))
  const hidden = all.filter(later)
  const missing = error && Object.keys(error.fields).length > 0
  return (
    <Form busy={busy} error={error} save={save} extra={extra} onSubmit={() => {
      const pick = (keys: string[]) => Object.fromEntries(keys.map((k) => [k, v[k] ?? '']))
      onSave({ ...pick(BASIC_KEYS), details: pick(fields.map((f) => f.key)) } as Values & { details: any })
    }}>
      {children}
      <Details fields={all.filter((f) => !later(f))} values={v} errors={error?.fields ?? {}} onChange={change} />
      {hidden.length > 0 && <details className="panel" open={hidden.some((f) => error?.fields[f.key]) || undefined}><summary><h3>Add optional details</h3><span>Or leave them for the parent to fill in</span><ChevronDown aria-hidden /></summary><div><Details fields={hidden} values={v} errors={error?.fields ?? {}} onChange={change} /></div></details>}
      <p className="hint">* Must be filled in.{Recogniser && ' The microphone uses your browser’s own speech service, which may send the sound to its maker.'}</p>
      {missing && <p className="problem" role="alert">Check the marked fields.</p>}
    </Form>
  )
}
