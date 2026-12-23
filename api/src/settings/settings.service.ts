import { Injectable } from '@nestjs/common'
import { audit } from '../audit/audit.service.js'
import type { Ctx, SchoolCtx } from '../common/context.js'
import { Db, type Tx } from '../common/db.js'
import { AppError } from '../common/errors.js'
import { type Area, AREA_KEYS, AREAS, type Level, moduleOf, type Override, type Role, roleAccess, ROLES } from '../common/permissions.js'
import { partOf, type Rules, rulesOf, type SettingDef, type SettingKey, SETTINGS, MODULES } from './registry.js'
import { SettingsRepository } from './settings.repository.js'

@Injectable()
export class SettingsService {
  constructor(private db: Db, private repo: SettingsRepository) {}

  private def(key: string): SettingDef {
    if (!Object.hasOwn(SETTINGS, key)) throw new AppError(404, 'NOT_FOUND', 'There is no such setting.')
    return SETTINGS[key as SettingKey]
  }

  /** Every setting's value today, including ones the school never changed. */
  async values(q: Tx): Promise<Record<SettingKey, any>> {
    const saved = Object.fromEntries((await this.repo.current(q)).map((r) => [r.key, r.value]))
    return Object.fromEntries(Object.entries(SETTINGS).map(([k, d]) => [k, saved[k] ?? d.start])) as Record<SettingKey, any>
  }

  /** What the school was given, and what its head hides of that. */
  async features(q: Tx) {
    const given = await this.repo.given(q)
    const shown = (await this.values(q)).modules as string[]
    return { features: given, hidden: given.filter((m) => !shown.includes(m)) }
  }
  /** A part that is new for the school is shown at once. What its head had hidden stays hidden. */
  async give(q: Tx, ctx: Ctx & { schoolId: string }, features: string[]) {
    const old = await this.features(q)
    if ([...features].sort().join() === [...old.features].sort().join()) return
    await this.repo.setGiven(q, features)
    await this.repo.add(q, ctx, 'modules', features.filter((m) => !old.hidden.includes(m)), null)
    // A change planned for later was made before the school had the new part.
    const added = features.filter((m) => !old.features.includes(m))
    for (const p of await this.repo.scheduled(q)) if (p.key === 'modules') await this.repo.add(q, ctx, 'modules', [...new Set([...(p.value as string[]), ...added])], p.effective_from)
    const names = (list: string[]) => MODULES.filter((m) => list.includes(m.value)).map((m) => m.label)
    await audit(q, ctx, 'changed', 'features', ctx.schoolId, { features: names(old.features) }, { features: names(features) })
  }

  /** A setting on any day: what applied then, not what applies today. */
  async over(q: Tx, key: SettingKey) {
    const list = await this.repo.over(q, key)
    return (day: string) => list.find((r) => r.effective_from <= day)?.value ?? SETTINGS[key].start
  }

  async look(q: Tx, modules: string[]) {
    const v = await this.values(q)
    return { colour: v.colour as string, icons: v.icons as string, menu: v.menu as string, font: v.font as string, textSize: v.textSize as string, modules, studentsWrite: v.studentsWrite === 'yes' }
  }

  list(ctx: SchoolCtx) {
    return this.db.tx(ctx, async (q) => {
      const values = await this.values(q)
      const scheduled = await this.repo.scheduled(q)
      const boards = await this.repo.boards(q)
      const given = await this.repo.given(q)
      const used = new Set<Rules>(boards.length ? boards.map((b) => rulesOf(b.template_key)) : ['main'])
      return (Object.entries(SETTINGS) as [string, SettingDef][]).filter(([key, d]) => {
        const part = partOf(key, d.group)
        return (!d.rules || used.has(d.rules)) && (!part || !ctx.modules || ctx.modules.includes(part))
      }).map(([key, { group, label, help, input, rules }]) => ({
        // With one set of rules, there is nothing to tell apart.
        key, group, label: rules && used.size === 1 ? label.split(':')[0]! : label, help,
        input: key === 'modules' ? { ...input, options: MODULES.filter((m) => given.includes(m.value)) } : input,
        value: key === 'modules' ? given.filter((m) => values.modules.includes(m)) : values[key as SettingKey],
        scheduled: scheduled.filter((s) => s.key === key).map((s) => ({ value: s.value, from: s.effective_from })),
      }))
    })
  }

  history(ctx: SchoolCtx, key: string) {
    this.def(key)
    return this.db.tx(ctx, (q) => this.repo.history(q, key))
  }

  change(ctx: SchoolCtx, key: string, value: unknown, from: string | null) {
    const checked = this.def(key).check.safeParse(value)
    if (!checked.success) throw new AppError(400, 'INVALID_INPUT', 'This value is not allowed here. Choose a listed option, or a number within the limit.')
    return this.db.tx(ctx, async (q) => {
      if (key === 'modules') {
        const given = await this.repo.given(q)
        if ((checked.data as string[]).some((m) => !given.includes(m))) throw new AppError(403, 'NOT_GIVEN', 'Your school does not have this part of the app. Ask AdyaSetu to add it.')
      }
      const before = (await this.values(q))[key as SettingKey]
      const row = await this.repo.add(q, ctx, key, checked.data, from)
      await audit(q, ctx, 'changed', 'setting', key, { value: before }, { value: checked.data, from: row!.effective_from })
    })
  }

  /** Puts back what applied before the last change, which stays in the history. A change planned for later is simply taken back, so that nothing happens on that day. */
  undo(ctx: SchoolCtx, key: string) {
    const def = this.def(key)
    return this.db.tx(ctx, async (q) => {
      const last = await this.repo.latest(q, key)
      if (!last) throw new AppError(409, 'NOTHING_TO_UNDO', 'This setting has not been changed.')
      if (await this.repo.cancelPlan(q, last.id)) return audit(q, ctx, 'undone', 'planned setting', key, { value: last.value, from: last.effective_from }, null)
      const value = (await this.repo.before(q, key, last.id, last.effective_from))?.value ?? def.start
      const row = await this.repo.add(q, ctx, key, value, last.effective_from)
      await audit(q, ctx, 'undone', 'setting', key, { value: last.value }, { value, from: row!.effective_from })
    })
  }

  permissions(ctx: SchoolCtx) {
    return this.db.tx(ctx, async (q) => {
      const o = (await this.repo.overrides(q)) as Override[]
      return {
        areas: AREA_KEYS.filter((area) => { const m = moduleOf(area); return !m || !ctx.modules || ctx.modules.includes(m) }).map((area) => ({
          area,
          label: AREAS[area].label,
          allowed: AREAS[area].allowed,
          access: Object.fromEntries(ROLES.map((r) => [r, roleAccess(r, area, o)])),
        })),
      }
    })
  }

  setPermission(ctx: SchoolCtx, role: Role, area: Area, access: Level) {
    if (role === 'admin') throw new AppError(400, 'ADMIN_FIXED', 'The head always has full access, so nobody can lock the school out.')
    if (!(AREAS[area].allowed as readonly Level[]).includes(access)) throw new AppError(400, 'INVALID_INPUT', 'This level is not available here.')
    return this.db.tx(ctx, async (q) => {
      const before = roleAccess(role, area, (await this.repo.overrides(q)) as Override[])
      await this.repo.setPermission(q, ctx.schoolId, role, area, access)
      await audit(q, ctx, 'changed', 'permission', `${role}/${area}`, { access: before }, { access })
    })
  }
}
