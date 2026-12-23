/** Who can do what. Every area starts with the least access each role needs; a school can change it on screen. */
export const ROLES = ['admin', 'teacher', 'accountant', 'transport_manager', 'driver', 'attendant'] as const
export type Role = (typeof ROLES)[number]

/** "own" means only the records this person works on, such as a teacher's own sections. */
export const LEVELS = ['none', 'own', 'view', 'edit'] as const
export type Level = (typeof LEVELS)[number]

/** `module` ties an area to a part of the app that a school can turn off. */
type AreaRule = { label: string; module?: string; allowed: readonly Level[]; defaults: Partial<Record<Role, Level>> }

export const AREAS = {
  school: { label: 'School details, boards, classes and subjects', allowed: ['none', 'view', 'edit'], defaults: { admin: 'edit' } },
  staff: { label: 'Staff', allowed: ['none', 'view', 'edit'], defaults: { admin: 'edit' } },
  batches: { label: 'Sections', allowed: ['none', 'own', 'view', 'edit'], defaults: { admin: 'edit', teacher: 'own', accountant: 'view' } },
  // Class teachers with "own" can also admit students to their own section.
  students: { label: 'Students', allowed: ['none', 'own', 'view', 'edit'], defaults: { admin: 'edit', teacher: 'own', accountant: 'view' } },
  attendance: { label: 'Student attendance', module: 'attendance', allowed: ['none', 'own', 'view', 'edit'], defaults: { admin: 'edit', teacher: 'own' } },
  staff_attendance: { label: 'Staff attendance', module: 'attendance', allowed: ['none', 'view', 'edit'], defaults: { admin: 'edit', accountant: 'view' } },
  timetable: { label: 'Timetable', module: 'timetable', allowed: ['none', 'own', 'view', 'edit'], defaults: { admin: 'edit', teacher: 'own' } },
  diary: { label: 'Diary', module: 'diary', allowed: ['none', 'own', 'edit'], defaults: { admin: 'edit', teacher: 'own' } },
  tests: { label: 'Syllabus and online tests', module: 'tests', allowed: ['none', 'own', 'edit'], defaults: { admin: 'edit', teacher: 'own' } },
  // "own" is the subjects someone teaches, and the report cards of the section they lead.
  exams: { label: 'Exams, marks and report cards', module: 'exams', allowed: ['none', 'own', 'view', 'edit'], defaults: { admin: 'edit', teacher: 'own' } },
  fees: { label: 'Fee structures and payments', module: 'fees', allowed: ['none', 'view', 'edit'], defaults: { admin: 'edit', accountant: 'edit' } },
  accounts: { label: 'Accounts, expenses and salaries', module: 'fees', allowed: ['none', 'view', 'edit'], defaults: { admin: 'edit', accountant: 'edit' } },
  // "own" is the bus someone drives or looks after today.
  transport: { label: 'Buses and trips', module: 'transport', allowed: ['none', 'own', 'view', 'edit'], defaults: { admin: 'edit', transport_manager: 'edit', driver: 'own', attendant: 'own' } },
  holidays: {
    label: 'Holidays',
    allowed: ['none', 'view', 'edit'],
    defaults: { admin: 'edit', teacher: 'view', accountant: 'view', transport_manager: 'view', driver: 'view', attendant: 'view' },
  },
  settings: { label: 'School preferences and rules', allowed: ['none', 'view', 'edit'], defaults: { admin: 'edit' } },
  audit: { label: 'Audit log', allowed: ['none', 'view'], defaults: { admin: 'view' } },
} as const satisfies Record<string, AreaRule>
export type Area = keyof typeof AREAS
export const AREA_KEYS = Object.keys(AREAS) as Area[]

export const moduleOf = (area: Area) => (AREAS[area] as AreaRule).module

export type Override = { role: Role; area: Area; access: Level }
export type Access = Record<Area, Level>

export function roleAccess(role: Role, area: Area, overrides: Override[]): Level {
  const start = (AREAS[area].defaults as Partial<Record<Role, Level>>)[role] ?? 'none'
  // The admin role is never overridden, so a school cannot lock itself out.
  if (role === 'admin') return start
  return overrides.find((o) => o.role === role && o.area === area)?.access ?? start
}

/** A person with several roles gets the widest access any of them gives. What the head set for this person alone goes before their roles, but takes nothing from someone with the head's access. */
export function accessFor(roles: Role[], overrides: Override[], modules: string[] | null, personal: Partial<Access> = {}): Access {
  const isOff = (area: Area) => {
    const m = moduleOf(area)
    return !!m && !!modules && !modules.includes(m)
  }
  const widest = (area: Area) =>
    isOff(area) ? 'none' : personal[area] && !roles.includes('admin') ? personal[area] : roles.map((r) => roleAccess(r, area, overrides)).reduce<Level>((a, b) => (LEVELS.indexOf(b) > LEVELS.indexOf(a) ? b : a), 'none')
  return Object.fromEntries(AREA_KEYS.map((a) => [a, widest(a)])) as Access
}

/** Where this person may change their own records: "own" is their level, or one role gives "own" while another lets them see everything. */
export function ownsFor(roles: Role[], overrides: Override[], access: Access, personal: Partial<Access> = {}): Area[] {
  return AREA_KEYS.filter((a) => access[a] === 'own' || (access[a] === 'view' && !personal[a] && roles.some((r) => roleAccess(r, a, overrides) === 'own')))
}
