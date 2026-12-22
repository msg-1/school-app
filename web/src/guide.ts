import type { Me } from './api'

const FILES: [string, string][] = [['admin', 'head'], ['accountant', 'accountant'], ['transport_manager', 'transport'], ['teacher', 'teacher'], ['driver', 'driver'], ['attendant', 'driver']]
/** The picture guide for someone's role, open at the page they are on. The guides are made in `site/`. */
export const guideUrl = (me: Me, path = '') => `/site/guides/${me.isStudent ? 'student' : path.startsWith('/my') ? 'parent' : FILES.find(([role]) => me.roles.includes(role))?.[1] ?? 'parent'}.html#${path}`
