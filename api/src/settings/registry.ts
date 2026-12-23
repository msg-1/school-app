import { z } from 'zod'
import { FIELDS } from '../students/fields.js'

/**
 * Every setting a school admin can change. Adding an entry here is all it takes:
 * the settings screen, checks, history and undo use this list.
 */
export type SettingDef = {
  group: string
  label: string
  help: string
  /** How the screen shows it. */
  input: { kind: 'choice'; options: { value: string | number; label: string }[] } | { kind: 'many'; options: { value: string; label: string }[] } | { kind: 'colour' | 'look'; options: { value: string; label: string }[] } | { kind: 'names'; options: [] } | { kind: 'number'; options: []; unit: string } | { kind: 'bands'; options: [] }
  check: z.ZodType
  start: unknown
  /** Shown only to a school that runs such a board. */
  rules?: Rules
}

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']
const monthOptions = MONTHS.map((label, i) => ({ value: i + 1, label }))
const month = z.int().min(1).max(12)

/** The parts of the app. The platform owner chooses which of them a school gets. */
export const MODULES = [
  { value: 'attendance', label: 'Attendance' },
  { value: 'timetable', label: 'Timetable' },
  { value: 'diary', label: 'Diary' },
  { value: 'fees', label: 'Fees and accounts' },
  { value: 'tests', label: 'Online tests' },
  { value: 'exams', label: 'Exams and report cards' },
  { value: 'transport', label: 'Transport' },
]
// Soft colours, but deep enough for white text on every one.
const COLOURS = [
  { value: '#4a6d9e', label: 'Soft blue' },
  { value: '#5c6a8a', label: 'Slate blue' },
  { value: '#3f777c', label: 'Teal' },
  { value: '#4b775f', label: 'Sage green' },
  { value: '#6c7041', label: 'Olive' },
  { value: '#74639a', label: 'Lavender' },
  { value: '#985a6d', label: 'Rose' },
  { value: '#965f45', label: 'Clay' },
  { value: '#636b77', label: 'Grey' },
]
// What each of these looks like is in `web/src/theme.ts`, under the same names.
const FONTS = [{ value: 'inter', label: 'Inter, professional and clear' }, { value: 'lexend', label: 'Lexend, clear and open' }, { value: 'nunito', label: 'Nunito, soft and round' }, { value: 'poppins', label: 'Poppins, modern and bold' }, { value: 'mukta', label: 'Mukta, simple and narrow' }]
const ICONS = [{ value: 'soft', label: 'Soft' }, { value: 'solid', label: 'Filled' }, { value: 'plain', label: 'One colour' }]
const TEXT_SIZES = [{ value: 'small', label: 'Small' }, { value: 'normal', label: 'Normal' }, { value: 'large', label: 'Large' }]
const MENUS = [{ value: 'white', label: 'White' }, { value: 'tint', label: 'Light school colour' }]

const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'].map((label, i) => ({ value: String(i), label }))
const fieldOptions = FIELDS.map((f) => ({ value: f.key, label: f.label }))
const someOf = (options: { value: string }[]) => z.array(z.enum(options.map((o) => o.value) as [string, ...string[]])).transform((v) => [...new Set(v)])
const oneOf = (options: { value: number }[]) => z.literal(options.map((o) => o.value))
const SESSIONS = [1, 2, 3, 4].map((n) => ({ value: n, label: n === 1 ? 'Once a day' : `${n} times a day` }))
const LATE_DAYS = [{ value: 0, label: 'The same day only' }, { value: 1, label: '1 day later' }, { value: 2, label: '2 days later' }, { value: 7, label: '7 days later' }]
const number = (max: number) => z.int().min(0).max(max)
const textOf = (options: { value: string }[]) => z.enum(options.map((o) => o.value) as [string, ...string[]])
const PLANS = [{ value: 'monthly', label: 'Monthly' }, { value: 'quarterly', label: 'Quarterly' }, { value: 'term', label: 'Two terms' }, { value: 'yearly', label: 'Once a year' }]
const JOINING = [{ value: 'rest', label: 'Only from the month they join' }, { value: 'all', label: 'The whole year' }]
const APPROVERS = [{ value: 'admin', label: 'Only the head' }, { value: 'everyone', label: 'Everyone who can change fees' }]
const LATE_FEES = [{ value: 'none', label: 'No late fee' }, { value: 'once', label: 'Once for each fee' }, { value: 'day', label: 'For each day' }, { value: 'month', label: 'For each month' }]
const ENTRY_DAYS = [{ value: 0, label: 'The same day only' }, { value: 1, label: '1 day back' }, { value: 7, label: '7 days back' }, { value: 31, label: '31 days back' }]
const RECEIPTS = [{ value: 'plain', label: '00012' }, { value: 'letter', label: 'R-00012' }, { value: 'year', label: '2026-27/00012' }]
const PART_MONTHS = [{ value: 'full', label: 'The full month' }, { value: 'half', label: 'Half, when starting after the 15th' }, { value: 'day', label: 'Only the days left' }]
const YES_NO = [{ value: 'yes', label: 'Yes' }, { value: 'no', label: 'No' }]
const SHOWS = [{ value: 'marks', label: 'Marks' }, { value: 'attendance', label: 'Attendance' }, { value: 'remarks', label: 'Class teacher’s remarks' }, { value: 'rank', label: 'Rank in the section' }]
const bands = (list: [string, number][]) => list.map(([name, from]) => ({ name, from }))
/** Bands of ten from A1 to C2, then D down to the pass mark. Highest first, and the last one starts at 0 so that every mark has a grade. */
const tens = (pass: number) => bands([['A1', 91], ['A2', 81], ['B1', 71], ['B2', 61], ['C1', 51], ['C2', 41], ['D', pass], ['E', 0]])

/** The exam rules a class follows. A school sees only those of the boards it runs. `main` is CBSE, own boards, and ICSE below Class 9, where the board sets no exam. */
export type Rules = 'main' | 'icse' | 'isc' | 'state' | 'inter'
export const rulesOf = (templateKey: string | null): Rules =>
  /^state-(pre-primary|primary|middle|secondary)$/.test(templateKey ?? '') ? 'state' : templateKey?.startsWith('state-') ? 'inter' : templateKey?.startsWith('isc-') ? 'isc' : templateKey === 'icse-secondary' ? 'icse' : 'main'
export const RULE_KEYS = {
  main: { pass: 'passPercent', grades: 'grades' }, icse: { pass: 'passIcse', grades: 'gradesIcse', need: 'needIcse' }, isc: { pass: 'passIsc', grades: 'gradesIsc', need: 'needIsc' },
  state: { pass: 'passState', grades: 'gradesState' }, inter: { pass: 'passInter', grades: 'gradesInter' },
} as const satisfies Record<Rules, { pass: string; grades: string; need?: string }>
const NEED = [{ value: 'five', label: 'Five subjects, with English' }, { value: 'all', label: 'Every subject' }]
const needFor = (rules: Rules, board: string): SettingDef => ({ group: 'Exams', rules, label: `Needed to pass: ${board}`, help: 'Papers of one subject, such as Physics, Chemistry and Biology in Science, count together.', input: { kind: 'choice', options: NEED }, check: textOf(NEED), start: 'five' })
const passFor = (rules: Rules, board: string, start: number, note = ''): SettingDef => ({ group: 'Exams', rules, label: `Pass mark: ${board}`, help: `The usual one. A board can have its own, set under Boards and streams.${note}`, input: { kind: 'number', options: [], unit: '%' }, check: number(100), start })
const gradesFor = (rules: Rules, board: string, start: { name: string; from: number }[], note = ''): SettingDef => ({
  group: 'Exams', rules, label: `Grades: ${board}`, help: `Percentages are rounded to a whole number first. Report cards already published keep their grades.${note}`, input: { kind: 'bands', options: [] },
  check: z.array(z.object({ name: z.string().trim().min(1).max(12), from: number(100) })).min(1).max(20)
    .refine((v) => v.at(-1)!.from === 0 && v.every((b, i) => !i || b.from < v[i - 1]!.from) && new Set(v.map((b) => b.name)).size === v.length),
  start,
})
const LOW = [{ value: 0, label: 'Do not warn' }, ...[60, 65, 70, 75, 80, 85, 90].map((n) => ({ value: n, label: `Below ${n}%` }))]

export const SETTINGS = {
  modules: {
    group: 'Parts of the app',
    label: 'Parts of the app this school uses',
    help: 'These are the parts your school has. Turning one off hides it from everyone. Its records are kept.',
    input: { kind: 'many', options: MODULES },
    check: z.array(z.enum(MODULES.map((m) => m.value) as [string, ...string[]])).transform((v) => [...new Set(v)]),
    start: MODULES.map((m) => m.value),
  },
  yearStart: {
    group: 'Academic year',
    label: 'Year starts from',
    help: 'Used when you add the next academic year.',
    input: { kind: 'choice', options: monthOptions },
    check: month,
    start: 6,
  },
  yearEnd: {
    group: 'Academic year',
    label: 'Year ends in',
    help: 'The year ends on the last day of this month.',
    input: { kind: 'choice', options: monthOptions },
    check: month,
    start: 4,
  },
  weeklyOff: {
    group: 'Attendance',
    label: 'Weekly days off',
    help: 'Attendance and the timetable skip these days.',
    input: { kind: 'many', options: WEEKDAYS },
    check: someOf(WEEKDAYS).refine((v) => v.length < 7),
    start: ['0'],
  },
  sessionsPerDay: {
    group: 'Attendance',
    label: 'How often is attendance taken?',
    help: 'A student marked present in only some sessions counts as a half day.',
    input: { kind: 'choice', options: SESSIONS },
    check: oneOf(SESSIONS),
    start: 1,
  },
  attendanceLateDays: {
    group: 'Attendance',
    label: 'How late can a teacher take or correct it?',
    help: 'The head can always correct any past day.',
    input: { kind: 'choice', options: LATE_DAYS },
    check: oneOf(LATE_DAYS),
    start: 0,
  },
  lowAttendance: {
    group: 'Attendance',
    label: 'Warn about low attendance',
    help: 'These students are highlighted in the register.',
    input: { kind: 'choice', options: LOW },
    check: oneOf(LOW),
    start: 75,
  },
  studentsWrite: {
    group: 'Diary',
    label: 'Can students write to their teachers?',
    help: 'Only students with their own login. Their parents see every message they send.',
    input: { kind: 'choice', options: YES_NO },
    check: textOf(YES_NO),
    start: 'yes',
  },
  admissionRequired: {
    group: 'Admission form',
    label: 'Must be filled in',
    help: 'Name, phone, admission number and joining date are always required. Bulk admission skips these.',
    input: { kind: 'many', options: fieldOptions },
    check: someOf(fieldOptions),
    start: [],
  },
  admissionHidden: {
    group: 'Admission form',
    label: 'Hide these fields',
    help: 'Hidden fields keep any details already saved.',
    input: { kind: 'many', options: fieldOptions },
    check: someOf(fieldOptions),
    start: [],
  },
  customFields: {
    group: 'Admission form',
    label: 'Your own fields',
    help: 'Such as House or Mother tongue.',
    input: { kind: 'names', options: [] },
    check: z.array(z.object({ id: z.string().regex(/^own_[a-z0-9]{6,12}$/), label: z.string().trim().min(1).max(60) })).max(20),
    start: [],
  },
  theoryMax: { group: 'Exams', label: 'Usual theory marks', help: 'Suggested when you add an exam. You can change it for each paper.', input: { kind: 'number', options: [], unit: 'marks' }, check: number(1000), start: 80 },
  internalMax: { group: 'Exams', label: 'Usual internal marks', help: 'Use 0 if you do not give internal marks.', input: { kind: 'number', options: [], unit: 'marks' }, check: number(1000), start: 20 },
  passPercent: passFor('main', 'all other classes', 33, ' For CBSE, your own boards, and ICSE below Class 9.'),
  grades: gradesFor('main', 'all other classes', tens(33), ' For CBSE, your own boards, and ICSE below Class 9.'),
  needIcse: needFor('icse', 'ICSE, Classes 9 and 10'),
  passIcse: passFor('icse', 'ICSE, Classes 9 and 10', 33),
  gradesIcse: gradesFor('icse', 'ICSE, Classes 9 and 10', tens(33)),
  needIsc: needFor('isc', 'ISC, Classes 11 and 12'),
  passIsc: passFor('isc', 'ISC, Classes 11 and 12', 35),
  gradesIsc: gradesFor('isc', 'ISC, Classes 11 and 12', tens(35)),
  passState: passFor('state', 'State Board, up to Class 10', 35, ' A subject can have its own, set under Classes and subjects. Hindi in Class 10 starts with 20, as the second language.'),
  gradesState: gradesFor('state', 'State Board, up to Class 10', tens(35), ' These are the bands of Telangana. Andhra Pradesh uses others.'),
  passInter: passFor('inter', 'Intermediate', 35),
  gradesInter: gradesFor('inter', 'Intermediate', bands([['A', 75], ['B', 60], ['C', 50], ['D', 35], ['Fail', 0]])),
  reportShows: {
    group: 'Exams',
    label: 'What report cards show',
    help: 'Subjects and grades are always shown. Turn marks off for grades only.',
    input: { kind: 'many', options: SHOWS },
    check: someOf(SHOWS),
    start: ['marks', 'attendance', 'remarks'],
  },
  feePlan: {
    group: 'Fees',
    label: 'Usual instalments',
    help: 'Suggested when you add a fee. You can change the dates and amounts of each one.',
    input: { kind: 'choice', options: PLANS },
    check: textOf(PLANS),
    start: 'quarterly',
  },
  joinMidYear: {
    group: 'Fees',
    label: 'Students who join during the year pay',
    help: 'A fee with a single due date is always charged in full.',
    input: { kind: 'choice', options: JOINING },
    check: textOf(JOINING),
    start: 'rest',
  },
  maxDiscount: {
    group: 'Fees',
    label: 'Highest discount',
    help: 'On each fee. Waivers have no limit.',
    input: { kind: 'number', options: [], unit: '%' },
    check: number(100),
    start: 20,
  },
  moneyApproval: {
    group: 'Fees',
    label: 'Who can give discounts, waive fees and cancel entries?',
    help: 'Every one of these needs a reason and stays in the records.',
    input: { kind: 'choice', options: APPROVERS },
    check: textOf(APPROVERS),
    start: 'admin',
  },
  lateFee: {
    group: 'Fees',
    label: 'Late fee',
    help: 'Suggested when a late payment is entered. The person entering it can leave it out.',
    input: { kind: 'choice', options: LATE_FEES },
    check: textOf(LATE_FEES),
    start: 'none',
  },
  lateFeeAmount: { group: 'Fees', label: 'Late fee amount', help: 'Each time, day or month, as chosen above.', input: { kind: 'number', options: [], unit: '₹' }, check: number(100_000), start: 50 },
  lateFeeGrace: { group: 'Fees', label: 'Days allowed after the due date', help: 'The late fee starts after these days.', input: { kind: 'number', options: [], unit: 'days' }, check: number(365), start: 5 },
  lateFeeMax: { group: 'Fees', label: 'Highest late fee', help: 'For each unpaid fee. 0 means no limit.', input: { kind: 'number', options: [], unit: '₹' }, check: number(1_000_000), start: 500 },
  exitNeedsFees: {
    group: 'Fees',
    label: 'Must fees be cleared before a student leaves?',
    help: 'Collecting or waiving both count. Fees due after the last day are dropped.',
    input: { kind: 'choice', options: YES_NO },
    check: textOf(YES_NO),
    start: 'yes',
  },
  busPartMonth: {
    group: 'Transport',
    label: 'A student who starts using the bus during a month pays',
    help: 'Later months are charged in full. Fees come from the student’s stop.',
    input: { kind: 'choice', options: PART_MONTHS },
    check: textOf(PART_MONTHS),
    start: 'full',
  },
  callDriver: {
    group: 'Transport',
    label: 'Can parents see the driver’s phone number?',
    help: 'Only parents of students on that bus. They can always call the school.',
    input: { kind: 'choice', options: YES_NO },
    check: textOf(YES_NO),
    start: 'yes',
  },
  stopRadius: {
    group: 'Transport',
    label: 'How near counts as reaching a stop?',
    help: 'Make it larger if stops are missed, and smaller if they are marked too early.',
    input: { kind: 'number', options: [], unit: 'metres' },
    check: z.int().min(30).max(1000),
    start: 150,
  },
  receiptStyle: {
    group: 'Accounts',
    label: 'Receipt numbers',
    help: 'Numbers run on without gaps. Old receipts keep the number they have.',
    input: { kind: 'choice', options: RECEIPTS },
    check: textOf(RECEIPTS),
    start: 'plain',
  },
  entryLateDays: {
    group: 'Accounts',
    label: 'How far back can money be entered?',
    help: 'The head can enter any past day.',
    input: { kind: 'choice', options: ENTRY_DAYS },
    check: oneOf(ENTRY_DAYS),
    start: 7,
  },
  openingBalance: {
    group: 'Accounts',
    label: 'Balance when you started using this app',
    help: 'Cash and bank together. All later balances count from it.',
    input: { kind: 'number', options: [], unit: '₹' },
    check: number(1_000_000_000),
    start: 0,
  },
  colour: {
    group: 'Colours and style',
    label: 'School colour',
    help: 'Fills the main buttons and marks what is chosen. Writing stays dark.',
    input: { kind: 'colour', options: COLOURS },
    check: z.enum(COLOURS.map((c) => c.value) as [string, ...string[]]),
    start: COLOURS[0]!.value,
  },
  icons: { group: 'Colours and style', label: 'Icons', help: 'In the menu and on every page.', input: { kind: 'look', options: ICONS }, check: textOf(ICONS), start: 'soft' },
  menu: { group: 'Colours and style', label: 'Side menu', help: 'The colour behind the menu.', input: { kind: 'look', options: MENUS }, check: textOf(MENUS), start: 'white' },
  font: { group: 'Colours and style', label: 'Letters', help: 'The style of all text in the app.', input: { kind: 'look', options: FONTS }, check: textOf(FONTS), start: 'inter' },
  textSize: { group: 'Colours and style', label: 'Text size', help: 'Small fits more on a screen. Large is easier to read.', input: { kind: 'look', options: TEXT_SIZES }, check: textOf(TEXT_SIZES), start: 'normal' },
} as const satisfies Record<string, SettingDef>
export type SettingKey = keyof typeof SETTINGS

/** The part of the app a group of rules is about. A school without that part does not see them. */
const GROUP_PART: Record<string, string> = { Attendance: 'attendance', Diary: 'diary', Exams: 'exams', Fees: 'fees', Accounts: 'fees', Transport: 'transport' }
/** The weekly days off are also for the timetable and the buses. */
export const partOf = (key: string, group: string) => (key === 'weeklyOff' ? undefined : GROUP_PART[group])

/** What a new school starts with. The admin can change all of it afterwards. */
export const PACKS = {
  small: { modules: ['attendance', 'fees', 'diary'], feePlan: 'monthly' },
  medium: { modules: ['attendance', 'timetable', 'diary', 'fees', 'exams', 'transport'], feePlan: 'term' },
  large: { modules: MODULES.map((m) => m.value) },
} satisfies Record<string, Partial<Record<SettingKey, unknown>>>
export type Pack = keyof typeof PACKS
