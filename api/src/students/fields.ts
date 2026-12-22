import { z } from 'zod'

/**
 * Optional admission fields. A school can hide any of them, make them required, or add its own in School settings.
 * `private` fields are shown only to admins and the student's own parents.
 */
export type FieldDef = { key: string; label: string; group: string; options?: string[]; digits?: number; date?: boolean; private?: boolean }

export const FIELDS: FieldDef[] = [
  { key: 'birthDate', label: 'Date of birth', group: 'Personal', date: true },
  { key: 'gender', label: 'Gender', group: 'Personal', options: ['Girl', 'Boy', 'Other'] },
  { key: 'identificationMark', label: 'Identification mark', group: 'Personal' },
  { key: 'fatherName', label: 'Father’s name', group: 'Parents and guardian' },
  { key: 'fatherOccupation', label: 'Father’s occupation', group: 'Parents and guardian' },
  { key: 'motherName', label: 'Mother’s name', group: 'Parents and guardian' },
  { key: 'motherOccupation', label: 'Mother’s occupation', group: 'Parents and guardian' },
  { key: 'guardianName', label: 'Guardian’s name', group: 'Parents and guardian' },
  { key: 'guardianOccupation', label: 'Guardian’s occupation', group: 'Parents and guardian' },
  { key: 'pen', label: 'PEN', group: 'Government records', digits: 11, private: true },
  { key: 'apaar', label: 'APAAR ID', group: 'Government records', digits: 12, private: true },
  { key: 'aadhaarLast4', label: 'Aadhaar, last 4 digits only', group: 'Government records', digits: 4, private: true },
  { key: 'caste', label: 'Caste', group: 'Government records', private: true },
  { key: 'religion', label: 'Religion', group: 'Government records', private: true },
  { key: 'previousSchool', label: 'Previous school', group: 'Previous school' },
  { key: 'previousTc', label: 'TC number', group: 'Previous school' },
  { key: 'previousClass', label: 'Class', group: 'Previous school' },
  { key: 'previousBoard', label: 'Board', group: 'Previous school' },
  { key: 'previousAddress', label: 'School address', group: 'Previous school' },
]

export type FormField = FieldDef & { required: boolean }
type FormSettings = { admissionHidden: string[]; admissionRequired: string[]; customFields: { id: string; label: string }[] }

/** The fields this school uses, in order. */
export function formFields(s: FormSettings): FormField[] {
  const own = s.customFields.map((f): FieldDef => ({ key: f.id, label: f.label, group: 'More details' }))
  return [...FIELDS.filter((f) => !s.admissionHidden.includes(f.key)), ...own].map((f) => ({ ...f, required: s.admissionRequired.includes(f.key) }))
}

const check = (f: FieldDef) => {
  if (f.date) return z.union([z.literal(''), z.iso.date('Enter a date.')])
  if (f.options) return z.union([z.literal(''), z.enum(f.options as [string, ...string[]])], { error: 'Choose one of the options.' })
  const t = z.string().trim().max(200, 'Keep this under 200 characters.')
  return f.digits ? t.regex(new RegExp(`^(\\d{${f.digits}})?$`), `Enter ${f.digits} digits.`) : t
}

/** Checks values against the form. Returns only fields the form has, and an error for each bad one. */
export function readDetails(fields: FormField[], input: Record<string, unknown>, needRequired: boolean) {
  const values: Record<string, string> = {}
  const errors: Record<string, string> = {}
  for (const f of fields) {
    const r = check(f).safeParse(input[f.key] ?? '')
    if (!r.success) errors[f.key] = r.error.issues[0]!.message
    else if (needRequired && f.required && !r.data) errors[f.key] = `Enter this. Your school requires it.`
    else values[f.key] = r.data
  }
  return { values, errors }
}
