import { z } from 'zod'

/**
 * Every setting a school admin can change. Adding an entry here is all it takes:
 * the settings screen, checks, history and undo use this list.
 */
export type SettingDef = {
  group: string
  label: string
  help: string
  /** How the screen shows it. */
  input: { kind: 'choice'; options: { value: string | number; label: string }[] } | { kind: 'many'; options: { value: string; label: string }[] } | { kind: 'colour'; options: { value: string; label: string }[] }
  check: z.ZodType
  start: unknown
}

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']
const monthOptions = MONTHS.map((label, i) => ({ value: i + 1, label }))
const month = z.int().min(1).max(12)

export const MODULES = [
  { value: 'attendance', label: 'Attendance' },
  { value: 'timetable', label: 'Timetable' },
  { value: 'diary', label: 'Diary' },
  { value: 'fees', label: 'Fees and accounts' },
  { value: 'tests', label: 'Online tests' },
  { value: 'exams', label: 'Exams and report cards' },
  { value: 'transport', label: 'Transport' },
]
// Dark enough for white text on every one.
const COLOURS = [
  { value: '#1f3a6e', label: 'Ink blue' },
  { value: '#7a1f2b', label: 'Maroon' },
  { value: '#14532d', label: 'Bottle green' },
  { value: '#4a2a6b', label: 'Purple' },
  { value: '#0f4c5c', label: 'Teal' },
  { value: '#2f3640', label: 'Slate' },
]

export const SETTINGS = {
  modules: {
    group: 'Modules',
    label: 'Parts of the app this school uses',
    help: 'Turning one off hides it from everyone. Its records are kept. Parts still being built appear when they are ready.',
    input: { kind: 'many', options: MODULES },
    check: z.array(z.enum(MODULES.map((m) => m.value) as [string, ...string[]])).transform((v) => [...new Set(v)]),
    start: MODULES.map((m) => m.value),
  },
  yearStart: {
    group: 'Academic year',
    label: 'First month',
    help: 'Used when you add the next academic year.',
    input: { kind: 'choice', options: monthOptions },
    check: month,
    start: 6,
  },
  yearEnd: {
    group: 'Academic year',
    label: 'Last month',
    help: 'The year ends on the last day of this month.',
    input: { kind: 'choice', options: monthOptions },
    check: month,
    start: 4,
  },
  colour: {
    group: 'Look',
    label: 'School colour',
    help: 'Used for the menu and buttons.',
    input: { kind: 'colour', options: COLOURS },
    check: z.enum(COLOURS.map((c) => c.value) as [string, ...string[]]),
    start: COLOURS[0]!.value,
  },
} as const satisfies Record<string, SettingDef>
export type SettingKey = keyof typeof SETTINGS

/** What a new school starts with. The admin can change all of it afterwards. */
export const PACKS = {
  small: { modules: ['attendance', 'fees', 'diary'] },
  medium: { modules: ['attendance', 'timetable', 'diary', 'fees', 'exams', 'transport'] },
  large: { modules: MODULES.map((m) => m.value) },
} satisfies Record<string, Partial<Record<SettingKey, unknown>>>
export type Pack = keyof typeof PACKS
