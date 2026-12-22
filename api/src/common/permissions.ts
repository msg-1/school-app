/** Who can do what. Every area starts with the least access each role needs; a school can change it on screen. */
export const ROLES = ['admin', 'teacher', 'accountant', 'transport_manager', 'driver', 'attendant'] as const
export type Role = (typeof ROLES)[number]

/** "own" means only the records this person works on, such as a teacher's own sections. */
export const LEVELS = ['none', 'own', 'view', 'edit'] as const
export type Level = (typeof LEVELS)[number]

type AreaRule = { label: string; allowed: readonly Level[]; defaults: Partial<Record<Role, Level>> }

export const AREAS = {
  school: { label: 'School details, classes and subjects', allowed: ['none', 'view', 'edit'], defaults: { admin: 'edit' } },
  staff: { label: 'Staff', allowed: ['none', 'view', 'edit'], defaults: { admin: 'edit' } },
  batches: { label: 'Sections', allowed: ['none', 'own', 'view', 'edit'], defaults: { admin: 'edit', teacher: 'own', accountant: 'view' } },
  holidays: {
    label: 'Holidays',
    allowed: ['none', 'view', 'edit'],
    defaults: { admin: 'edit', teacher: 'view', accountant: 'view', transport_manager: 'view', driver: 'view', attendant: 'view' },
  },
  settings: { label: 'Admin settings', allowed: ['none', 'view', 'edit'], defaults: { admin: 'edit' } },
  audit: { label: 'Audit log', allowed: ['none', 'view'], defaults: { admin: 'view' } },
} as const satisfies Record<string, AreaRule>
export type Area = keyof typeof AREAS
export const AREA_KEYS = Object.keys(AREAS) as Area[]

export type Override = { role: Role; area: Area; access: Level }
export type Access = Record<Area, Level>

export function roleAccess(role: Role, area: Area, overrides: Override[]): Level {
  const start = (AREAS[area].defaults as Partial<Record<Role, Level>>)[role] ?? 'none'
  // The admin role is never overridden, so a school cannot lock itself out.
  if (role === 'admin') return start
  return overrides.find((o) => o.role === role && o.area === area)?.access ?? start
}

/** A person with several roles gets the widest access any of them gives. */
export function accessFor(roles: Role[], overrides: Override[]): Access {
  const widest = (area: Area) =>
    roles.map((r) => roleAccess(r, area, overrides)).reduce<Level>((a, b) => (LEVELS.indexOf(b) > LEVELS.indexOf(a) ? b : a), 'none')
  return Object.fromEntries(AREA_KEYS.map((a) => [a, widest(a)])) as Access
}
