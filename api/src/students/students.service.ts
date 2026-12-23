import { Injectable } from '@nestjs/common'
import { audit } from '../audit/audit.service.js'
import { AuthRepository } from '../auth/auth.repository.js'
import type { Ctx, SchoolCtx } from '../common/context.js'
import { Db, type Row, type Tx } from '../common/db.js'
import { AppError, notFound } from '../common/errors.js'
import { csv, rupees } from '../common/money.js'
import { hashPassword, temporaryPassword } from '../common/passwords.js'
import { hashToken, newToken } from '../common/session.js'
import { FeesRepository } from '../fees/fees.repository.js'
import { PasswordRequests } from '../platform/requests.js'
import { SettingsService } from '../settings/settings.service.js'
import { StaffRepository } from '../staff/staff.repository.js'
import { StaffService } from '../staff/staff.service.js'
import { nice } from '../attendance/attendance.service.js'
import { FIELDS, type FormField, formFields, readDetails } from './fields.js'
import { email } from '../common/validate.js'
import { type Search, StudentsRepository } from './students.repository.js'

export type StudentInput = {
  firstName: string; lastName: string; phone: string | null; email: string; address: string
  admissionNo: string; joinedOn: string; details: Record<string, unknown>
}
export type BulkRow = { firstName: string; lastName: string; phone: string | null; admissionNo: string }
type StudentPassword = { name: string; login: string; password: string }
type Password = { name: string; phone: string; password: string }

const PAGE = 50
export const PRIVATE = new Set(FIELDS.filter((f) => f.private).map((f) => f.key))
const isAdmin = (ctx: SchoolCtx) => ctx.roles.includes('admin')
/** What a parent may fill in from home, besides the admission fields. */
const CONTACT: Record<string, string> = { email: 'Email', address: 'Address' }

/** The audit log is open to more people than caste, religion or government IDs are, so it only notes that they changed. */
const forLog = (b: Row) => ({
  name: `${b.firstName ?? b.first_name} ${b.lastName ?? b.last_name}`.trim(),
  phone: b.phone, email: b.email, address: b.address, admissionNo: b.admissionNo ?? b.admission_no, joinedOn: b.joinedOn ?? b.joined_on,
  ...Object.fromEntries(Object.entries(b.details as Row).filter(([k, v]) => v && !PRIVATE.has(k))),
})
const privateChanged = (a: Row, b: Row) => [...PRIVATE].filter((k) => (a[k] ?? '') !== (b[k] ?? ''))

const dayBefore = (d: string) => new Date(Date.parse(d) - 86_400_000).toISOString().slice(0, 10)

@Injectable()
export class StudentsService {
  constructor(
    private db: Db,
    private repo: StudentsRepository,
    private settings: SettingsService,
    private staff: StaffRepository,
    private staffService: StaffService,
    private auth: AuthRepository,
    private fees: FeesRepository,
    private requests: PasswordRequests,
  ) {}

  today(q: Tx) {
    return this.repo.today(q)
  }
  /** See FeesRepository.turn. */
  turn(q: Tx) {
    return this.fees.turn(q)
  }
  /** Charges the fees of the section the students are now in, and their bus. */
  private async charge(q: Tx, ids: string[]) {
    await this.fees.sync(q, ids, await this.settings.values(q))
  }

  private ownOnly = (ctx: SchoolCtx) => (ctx.access.students === 'own' ? ctx.staffId : null)

  /** The form as this person may see it. */
  async form(q: Tx, showPrivate: boolean): Promise<FormField[]> {
    return formFields(await this.settings.values(q)).filter((f) => showPrivate || !f.private)
  }
  getForm(ctx: SchoolCtx) {
    return this.db.tx(ctx, (q) => this.form(q, isAdmin(ctx)))
  }

  async list(ctx: SchoolCtx, s: Omit<Search, 'staffId'>) {
    return { ...(await this.db.tx(ctx, (q) => this.repo.list(q, { ...s, staffId: this.ownOnly(ctx) }, PAGE))), size: PAGE }
  }

  get(ctx: SchoolCtx, id: string) {
    return this.db.tx(ctx, async (q) => {
      const found = await this.repo.find(q, id, this.ownOnly(ctx))
      if (!found) throw notFound('student')
      // A teacher who only teaches a subject there sees who it is, and nothing personal.
      if (ctx.access.students === 'own' && found.class_teacher_id !== ctx.staffId)
        return { id, name: found.name, first_name: found.first_name, last_name: found.last_name, admission_no: found.admission_no, exited_on: found.exited_on, section: found.section, year: found.year, batch_id: found.batch_id, class_teacher_id: found.class_teacher_id, history: await this.repo.history(q, id), limited: true }
      const fields = await this.form(q, isAdmin(ctx))
      const g = await this.repo.guardian(q, id)
      const p = ctx.access.students === 'edit' ? await this.repo.pending(q, id) : null
      const own = await this.repo.loginOf(q, id)
      const { user_id: _, login_on: __, ...s } = found
      return {
        ...s,
        details: Object.fromEntries(fields.map((f) => [f.key, s.details[f.key] ?? ''])),
        parent: g ? { phone: g.phone, hasLoggedIn: !g.must_change_password } : null,
        login: own?.login_on ? { name: own.username.toUpperCase(), hasLoggedIn: !own.must_change_password } : null,
        history: await this.repo.history(q, id),
        pending: p && {
          submitted_at: p.submitted_at, byLogin: p.by_login,
          changes: this.describe(p.changes, s, fields).filter((c) => isAdmin(ctx) || !PRIVATE.has(c.key)),
          hidden: !isAdmin(ctx) && Object.keys(p.changes).some((k) => PRIVATE.has(k)),
        },
      }
    })
  }
  private describe(changes: Row, s: Row, fields: FormField[]) {
    return Object.entries(changes).map(([key, to]) => ({
      key, to, label: CONTACT[key] ?? fields.find((f) => f.key === key)?.label ?? FIELDS.find((f) => f.key === key)?.label ?? 'Removed field',
      from: key in CONTACT ? s[key] : (s.details[key] ?? ''),
    }))
  }

  /** Returns temporary passwords only for parents who had no login, and for the students when `logins` asks for theirs. */
  async admit(ctx: SchoolCtx, b: StudentInput, batchId: string | null, logins: boolean) {
    const { ids, passwords, students } = await this.admitAll(ctx, [b], batchId, true, logins)
    return { id: ids[0], password: passwords[0] ?? null, student: students[0] ?? null }
  }
  async bulkAdmit(ctx: SchoolCtx, batchId: string, joinedOn: string, rows: BulkRow[], logins: boolean) {
    const { ids, passwords, students } = await this.admitAll(ctx, rows.map((r) => ({ ...r, email: '', address: '', joinedOn, details: {} })), batchId, false, logins)
    return { added: ids.length, passwords, students }
  }

  private async admitAll(ctx: SchoolCtx, list: StudentInput[], batchId: string | null, single: boolean, logins: boolean) {
    // Hashing is slow on purpose, so it is done before the database is held up.
    const phones = [...new Set(list.map((b) => b.phone).filter((p) => p !== null))]
    const made = new Map(await Promise.all(phones.map(async (p) => { const password = temporaryPassword(); return [p, { password, hash: await hashPassword(password) }] as const })))
    const ready = await this.passwords(logins ? list.length : 0)
    return this.db.tx(ctx, async (q) => {
      await this.fees.turn(q)
      const batch = batchId ? await this.openBatch(q, ctx, batchId) : null
      if (!batch && ctx.access.students !== 'edit') throw new AppError(403, 'NOT_ALLOWED', 'Choose your own section. Only the class teacher or the office can admit students.')
      const fields = await this.form(q, isAdmin(ctx))
      const ids: string[] = []
      const passwords: Password[] = []
      const students: StudentPassword[] = []
      for (const [i, b] of list.entries()) {
        const d = readDetails(fields, b.details, single)
        if (Object.keys(d.errors).length) throw new AppError(400, 'INVALID_INPUT', 'Check the marked fields.', d.errors)
        const id = await this.repo.add(q, ctx.schoolId, { ...b, details: d.values }).catch((e) => {
          if (single || (e as { constraint?: string }).constraint !== 'students_admission_no') throw e
          throw new AppError(409, 'DUPLICATE', `Row ${i + 1}: admission number ${b.admissionNo} is already used. Nobody was admitted.`)
        })
        if (batch) await this.repo.enrol(q, ctx.schoolId, id, batch.id, this.firstDay(batch, b.joinedOn))
        if (b.phone) {
          const m = made.get(b.phone)!
          const { userId, isNew } = await this.staffService.findOrAddUser(q, { phone: b.phone, email: null }, m.hash)
          await this.repo.setGuardian(q, ctx.schoolId, id, userId)
          if (isNew) passwords.push({ name: `${b.firstName} ${b.lastName}`.trim(), phone: b.phone, password: m.password })
        }
        if (logins) students.push(await this.giveLogin(q, { id, name: `${b.firstName} ${b.lastName}`.trim() }, ready[i]!))
        await audit(q, ctx, 'admitted', 'student', id, null, { ...forLog({ ...b, details: d.values }), section: batch?.section, ...(logins && { studentLogin: 'made' }) })
        ids.push(id)
      }
      if (batch) await this.charge(q, ids)
      return { ids, passwords, students }
    })
  }

  /** Someone who left before this app was used: a record only, with no section or login. */
  addPast(ctx: SchoolCtx, b: StudentInput & { exitedOn: string; tcNo: string; exitReason: string }) {
    if (b.exitedOn < b.joinedOn) throw new AppError(400, 'INVALID_INPUT', 'They cannot leave before they joined.', { exitedOn: 'This is before the joining date.' })
    return this.db.tx(ctx, async (q) => {
      const id = await this.repo.add(q, ctx.schoolId, { ...b, details: {} })
      await audit(q, ctx, 'added', 'past student', id, null, { ...forLog({ ...b, details: {} }), left: b.exitedOn, tcNo: b.tcNo })
      return { id }
    })
  }

  async update(ctx: SchoolCtx, id: string, b: StudentInput) {
    const password = temporaryPassword()
    const hash = await hashPassword(password)
    return this.db.tx(ctx, async (q) => {
      await this.fees.turn(q)
      const old = await this.repo.find(q, id)
      if (!old) throw notFound('student')
      const d = readDetails(await this.form(q, isAdmin(ctx)), b.details, !old.exited_on)
      if (Object.keys(d.errors).length) throw new AppError(400, 'INVALID_INPUT', 'Check the marked fields.', d.errors)
      // Keeps what this person cannot see, and hidden fields.
      const details = { ...old.details, ...d.values }
      await this.repo.update(q, id, { ...b, details })
      let made: Password | null = null
      if (b.phone !== old.phone && !old.exited_on) {
        const u = b.phone ? await this.staffService.findOrAddUser(q, { phone: b.phone, email: null }, hash) : null
        await this.repo.setGuardian(q, ctx.schoolId, id, u?.userId ?? null)
        if (u?.isNew) made = { name: old.name, phone: b.phone!, password }
      }
      // Fees for new students depend on the joining date.
      if (b.joinedOn !== old.joined_on && !old.exited_on) {
        await this.moveJoining(q, id, old.joined_on, b.joinedOn)
        await this.charge(q, [id])
      }
      const secret = privateChanged(old.details, details)
      await audit(q, ctx, 'changed', 'student', id, forLog(old), { ...forLog({ ...b, details }), ...(secret.length && { privateFieldsChanged: secret }) })
      return { password: made }
    })
  }

  /** The first section begins on the joining date, so it moves when that date is corrected. */
  private async moveJoining(q: Tx, id: string, was: string, now: string) {
    const first = await this.repo.firstPlace(q, id)
    const day = (d: string) => (d < first!.starts_on ? first!.starts_on : d)
    if (!first || first.from_date !== day(was) || day(now) === first.from_date) return
    if (day(now) > first.ends_on || (first.to_date && day(now) > first.to_date) || (await this.repo.markedBefore(q, id, day(now))))
      throw new AppError(409, 'ALREADY_MARKED', 'They were already in a section before this day, with attendance. Choose an earlier day.', { joinedOn: 'They have attendance from before this day.' })
    await this.repo.startPlace(q, first.id, day(now))
  }
  changeSection(ctx: SchoolCtx, id: string, batchId: string, from: string) {
    return this.db.tx(ctx, async (q) => {
      await this.fees.turn(q)
      const s = await this.present(q, id)
      let at = await this.repo.place(q, id)
      if (at?.batch_id === batchId) throw new AppError(409, 'SAME_SECTION', 'They are already in this section.')
      const batch = await this.openBatch(q, ctx, batchId)
      const now = at && (await this.repo.batch(q, at.batch_id))
      if (now?.status === 'current' && batch.status === 'future') throw new AppError(409, 'NEXT_YEAR', 'This section is of the next year. Use Move to next year, so that this year stays complete.')
      if (now?.status === 'future' && batch.status === 'current') {
        // They were moved up by mistake. This year's place opens again as it was, and the change goes on from there.
        await this.repo.undoMoveUp(q, at!.id)
        at = await this.repo.place(q, id)
      }
      const start = this.firstDay(batch, from)
      if (at?.batch_id !== batchId) {
        if (await this.repo.markedOnOrAfter(q, id, start)) throw new AppError(409, 'ALREADY_MARKED', 'Attendance is already saved for that day. Choose a later day.')
        const before = at && start <= at.from_date ? await this.repo.placeBefore(q, id) : null
        const follows = before && before.to_date === dayBefore(at!.from_date)
        // A move taken back: the place before it opens again as it was.
        if (follows && before.batch_id === batchId) await this.repo.undoMoveUp(q, at!.id)
        else if (at && start <= at.from_date) {
          // Another plan in place of the one that has not begun, or from the same day.
          if (follows && start <= before.from_date) throw new AppError(409, 'TOO_EARLY', `They have been in their section since ${nice(before.from_date)}. Choose a later day.`)
          if (follows) await this.repo.endPlace(q, before.id, dayBefore(start))
          await this.repo.moveEnrolment(q, at.id, batchId, follows ? start : at.from_date)
        } else {
          if (at) await this.repo.closeEnrolment(q, id, dayBefore(start))
          await this.repo.enrol(q, ctx.schoolId, id, batchId, start)
        }
        await this.repo.keepElectives(q, id)
      }
      await this.charge(q, [id])
      await audit(q, ctx, 'changed', 'student section', id, { name: s.name, section: s.next?.section ?? s.section }, { section: batch.section, from: (await this.repo.place(q, id))!.from_date })
      return { differences: ctx.access.fees === 'none' ? [] : await this.fees.differences(q, id) }
    })
  }

  exit(ctx: SchoolCtx, id: string, on: string, tcNo: string, reason: string) {
    return this.db.tx(ctx, (q) => this.recordExit(q, ctx, id, on, tcNo, reason))
  }
  /** Also used for everyone who leaves at the end of a year. */
  async recordExit(q: Tx, ctx: SchoolCtx, id: string, on: string, tcNo: string, reason: string) {
    await this.fees.turn(q)
    const s = await this.present(q, id)
    const today = await this.repo.today(q)
    if (on > today) throw new AppError(400, 'INVALID_INPUT', 'Choose today or an earlier day.', { on: 'This day has not come yet.' })
    // Someone already moved to next year may still leave before it begins.
    const at = await this.repo.place(q, id)
    const since = at && at.from_date <= today ? at.from_date : s.joined_on
    if (on < since) throw new AppError(400, 'INVALID_INPUT', 'They joined after this day.', { on: `Choose ${since} or later.` })
    await this.fees.lock(q, [id])
    await this.fees.dropAfter(q, id, on)
    const due = await this.fees.dueOf(q, id)
    if (due > 0 && ctx.modules?.includes('fees') !== false && (await this.settings.values(q)).exitNeedsFees === 'yes')
      throw new AppError(409, 'DUES_LEFT', `${rupees(due)} is still to be paid. Collect or waive it first.`)
    await this.repo.endEnrolments(q, id, on)
    await this.repo.endRide(q, id, on)
    await this.repo.setExit(q, id, on, tcNo, reason)
    await this.repo.removeLinks(q, id)
    await audit(q, ctx, 'recorded the exit of', 'student', id, { name: s.name, section: s.section }, { left: on, tcNo, reason })
  }
  /** Corrects what was written about an exit. The last day of a student who was in a section also ends their fees and attendance, so that is not changed here. */
  changeExit(ctx: SchoolCtx, id: string, on: string, tcNo: string, reason: string) {
    return this.db.tx(ctx, async (q) => {
      const s = await this.repo.find(q, id)
      if (!s?.exited_on) throw notFound('past student')
      if (on !== s.exited_on) {
        if (await this.repo.wasEnrolled(q, id)) throw new AppError(409, 'HAD_SECTION', 'To change the last day, bring the student back and record the exit again.')
        if (on < s.joined_on || on > (await this.repo.today(q))) throw new AppError(400, 'INVALID_INPUT', 'Check the marked fields.', { on: 'Choose a day after they joined, up to today.' })
      }
      await this.repo.setExit(q, id, on, tcNo, reason)
      await audit(q, ctx, 'corrected the exit of', 'student', id, { name: s.name, left: s.exited_on, tcNo: s.tc_no, reason: s.exit_reason }, { left: on, tcNo, reason })
    })
  }
  /** Undoes an exit made by mistake. The student then needs a section again. The phone may have been changed meanwhile, so the parent login follows it. */
  async bringBack(ctx: SchoolCtx, id: string) {
    const password = temporaryPassword()
    const hash = await hashPassword(password)
    return this.db.tx(ctx, async (q) => {
      await this.fees.turn(q)
      const s = await this.repo.find(q, id)
      if (!s?.exited_on) throw notFound('past student')
      await this.repo.setExit(q, id, null, '', '')
      const u = s.phone ? await this.staffService.findOrAddUser(q, { phone: s.phone, email: null }, hash) : null
      await this.repo.setGuardian(q, ctx.schoolId, id, u?.userId ?? null)
      await audit(q, ctx, 'brought back', 'student', id, { left: s.exited_on, tcNo: s.tc_no, reason: s.exit_reason }, { name: s.name })
      return { password: u?.isNew ? { name: s.name, phone: s.phone, password } : null }
    })
  }

  async resetParentPassword(ctx: SchoolCtx, id: string) {
    const password = temporaryPassword()
    const hash = await hashPassword(password)
    return this.db.tx(ctx, async (q) => {
      const s = await this.present(q, id)
      const g = await this.repo.guardian(q, id)
      if (!g) throw new AppError(409, 'NO_LOGIN', 'Add a phone number first. The parent logs in with it.')
      // A parent who works here could be an admin, so their password is reset only from the staff list.
      if (g.is_staff && !ctx.isPlatformOwner) throw new AppError(409, 'IS_STAFF', 'This parent also works here. Reset their password on the Staff page.')
      if (await this.staff.isShared(q, g.user_id, ctx.schoolId)) await this.requests.use(q, ctx, g.user_id)
      else await this.requests.close(q, g.user_id, ctx.schoolId)
      await this.auth.setPassword(q, g.user_id, hash, true)
      await audit(q, ctx, 'password reset', 'parent of student', id, null, { name: s.name })
      return { name: s.name, phone: g.phone, password }
    })
  }

  /** Gives a login to every student of a section who has none. The passwords are shown once. */
  async makeLogins(ctx: SchoolCtx, batchId: string) {
    // Read first, because hashing is slow on purpose and must not hold up the database.
    const count = await this.db.tx({ ...ctx, once: null }, async (q) => { await this.openBatch(q, ctx, batchId); return (await this.repo.withoutLogin(q, batchId)).length })
    const ready = await this.passwords(count)
    return this.db.tx(ctx, async (q) => {
      const b = await this.openBatch(q, ctx, batchId)
      const list = await this.repo.withoutLogin(q, batchId)
      if (list.length > ready.length) throw new AppError(409, 'LIST_CHANGED', 'The students of this section have changed. Try again.')
      const made: StudentPassword[] = []
      for (const [i, s] of list.entries()) made.push(await this.giveLogin(q, s, ready[i]!))
      if (made.length) await audit(q, ctx, 'made logins for', 'section', batchId, null, { section: b.section, students: made.map((m) => m.name) })
      return made
    })
  }
  /** Makes one student's login, or gives it a new temporary password. */
  async resetLogin(ctx: SchoolCtx, id: string) {
    const [ready] = await this.passwords(1)
    return this.db.tx(ctx, async (q) => {
      const s = await this.mayManage(q, ctx, id)
      const made = await this.giveLogin(q, s, ready!)
      await audit(q, ctx, s.login_on ? 'password reset' : 'made a login for', 'student', id, null, { name: s.name })
      return made
    })
  }
  stopLogin(ctx: SchoolCtx, id: string) {
    return this.db.tx(ctx, async (q) => {
      const s = await this.mayManage(q, ctx, id)
      if (!s.login_on) throw new AppError(409, 'NO_LOGIN', `${s.name} has no login.`)
      await this.repo.loginOff(q, id)
      await this.auth.endSessions(q, s.user_id)
      await audit(q, ctx, 'turned off the login of', 'student', id, { name: s.name }, null)
    })
  }
  /** A parent may give their child a new password, so that the school is not needed for it. Only the school makes a login. */
  async resetByParent(ctx: Ctx & { schoolId: string }, q: Tx, s: Row, ready: { password: string; hash: string }) {
    if (!s.login_on) throw new AppError(409, 'NO_LOGIN', `${s.name} has no login yet. Ask the school for one.`)
    const made = await this.giveLogin(q, s, ready)
    await audit(q, ctx, 'password reset', 'student', s.id, null, { name: s.name, by: 'parent' })
    return made
  }
  passwords(count: number) {
    return Promise.all(Array.from({ length: count }, async () => { const password = temporaryPassword(); return { password, hash: await hashPassword(password) } }))
  }
  private async giveLogin(q: Tx, s: Row, made: { password: string; hash: string }): Promise<StudentPassword> {
    const u = await this.repo.setLogin(q, s.id, made.hash)
    await this.auth.setPassword(q, u.user_id, made.hash, true)
    return { name: s.name, login: u.username.toUpperCase(), password: made.password }
  }
  /** The office, or the class teacher for their own section. */
  private async mayManage(q: Tx, ctx: SchoolCtx, id: string) {
    const s = await this.present(q, id)
    if (ctx.access.students !== 'edit' && !(ctx.owns.includes('students') && s.class_teacher_id === ctx.staffId)) throw new AppError(403, 'NOT_ALLOWED', 'Only the class teacher or the office can do this.')
    return s
  }

  /** For a parent whose login is also used at another school. */
  askReset(ctx: SchoolCtx, id: string) {
    return this.db.tx(ctx, async (q) => {
      const s = await this.present(q, id)
      const g = await this.repo.guardian(q, id)
      if (!g) throw notFound('parent')
      await this.requests.ask(q, ctx, g.user_id, `Parent of ${s.name}`)
    })
  }

  async createLink(ctx: SchoolCtx, id: string) {
    const token = newToken()
    await this.db.tx(ctx, async (q) => {
      const s = await this.repo.find(q, id)
      if (!s) throw notFound('student')
      await this.repo.removeLinks(q, id)
      await this.repo.addLink(q, hashToken(token), ctx.schoolId, id)
      await audit(q, ctx, 'made an update link for', 'student', id, null, { name: s.name })
    })
    return { path: `/update/${token}` }
  }
  /** Opens a link without a login. It shows the first name and the empty fields, never what is already saved. */
  async openLink(token: string) {
    return this.withLink(token, async (q, s) => ({ firstName: s.first_name, school: (await this.auth.schoolName(q))!.name, fields: await this.missing(q, s) }))
  }
  async submitByLink(token: string, values: Record<string, unknown>) {
    await this.withLink(token, async (q, s) => {
      // First, so that of two people sending at once only one gets through. A refused form brings the link back.
      if (!(await this.repo.removeLinks(q, s.id)).length) throw this.linkOver()
      await this.submit(q, s, values, null)
    })
  }
  private linkOver() {
    return new AppError(404, 'LINK_OVER', 'This link has expired or was already used. Ask the school for a new one.')
  }
  private async withLink<T>(token: string, work: (q: Tx, s: Row) => Promise<T>) {
    const target = await this.db.tx(null, (q) => this.repo.linkTarget(q, hashToken(token)))
    if (!target) throw this.linkOver()
    return this.db.tx({ schoolId: target.school_id, isPlatformOwner: false }, async (q) => {
      const s = await this.repo.find(q, target.student_id)
      if (!s) throw notFound('student')
      return work(q, s)
    })
  }
  /** Fields a parent can still fill in. Details the school has already checked stay locked. */
  async missing(q: Tx, s: Row): Promise<FormField[]> {
    const contact = Object.entries(CONTACT).filter(([k]) => !s[k]).map(([key, label]) => ({ key, label, group: 'Contact', required: false }))
    return [...contact, ...(await this.form(q, true)).filter((f) => !s.details[f.key])]
  }
  async submit(q: Tx, s: Row, input: Record<string, unknown>, userId: string | null) {
    const { values, errors } = readDetails(await this.missing(q, s), input, false)
    const mail = email.safeParse(values.email ?? '')
    if (!mail.success) errors.email = mail.error.issues[0]!.message
    if (Object.keys(errors).length) throw new AppError(400, 'INVALID_INPUT', 'Check the marked fields.', errors)
    const filled = Object.fromEntries(Object.entries(values).filter(([, v]) => v))
    const empty = userId ? Object.keys(values).filter((k) => !values[k] && k in input) : []
    if (empty.length) await this.repo.takeBack(q, s.id, empty)
    if (!Object.keys(filled).length) {
      if (empty.length) return
      throw new AppError(400, 'INVALID_INPUT', 'Fill in at least one field.')
    }
    await this.repo.submit(q, s.school_id, s.id, filled, userId)
  }

  review(ctx: SchoolCtx, id: string, accept: boolean) {
    return this.db.tx(ctx, async (q) => {
      const s = await this.repo.find(q, id)
      const p = s && (await this.repo.pending(q, id))
      if (!p) throw new AppError(404, 'NOT_FOUND', 'There is nothing waiting for review.')
      if (!isAdmin(ctx) && Object.keys(p.changes).some((k) => PRIVATE.has(k)))
        throw new AppError(403, 'NOT_ALLOWED', 'These details include caste, religion or government IDs, so the head must review them.')
      if (accept) {
        const { email, address, ...details } = p.changes
        const now = { ...s, email: email ?? s.email, address: address ?? s.address, details: { ...s.details, ...details } }
        await this.repo.update(q, id, { firstName: s.first_name, lastName: s.last_name, phone: s.phone, admissionNo: s.admission_no, joinedOn: s.joined_on, email: now.email, address: now.address, details: now.details })
        await audit(q, ctx, 'accepted details for', 'student', id, forLog(s), { ...forLog(now), privateFieldsChanged: privateChanged(s.details, now.details) })
      } else await audit(q, ctx, 'rejected details for', 'student', id, null, { name: s.name })
      await this.repo.review(q, p.id, accept ? 'accepted' : 'rejected', ctx.userId)
    })
  }

  electives(ctx: SchoolCtx, batchId: string) {
    return this.db.tx(ctx, async (q) => {
      await this.openBatch(q, ctx, batchId)
      return { subjects: await this.repo.electives(q, batchId), students: await this.repo.electiveChoices(q, batchId) }
    })
  }
  /** Each student listed gets exactly these electives. All are saved, or none. */
  setElectives(ctx: SchoolCtx, batchId: string, choices: { studentId: string; subjectIds: string[] }[]) {
    return this.db.tx(ctx, async (q) => {
      const b = await this.openBatch(q, ctx, batchId)
      const subjects = new Map((await this.repo.electives(q, batchId)).map((s) => [s.id as string, s.name as string]))
      const students = new Map((await this.repo.electiveChoices(q, batchId)).map((s) => [s.id as string, s]))
      const names = (ids: Iterable<string>) => [...ids].map((id) => subjects.get(id)!)
      for (const c of choices) {
        const s = students.get(c.studentId)
        const [now, want] = [new Set<string>(s?.subjects), new Set(c.subjectIds)]
        if (!s || [...want].some((id) => !subjects.has(id))) throw new AppError(409, 'LIST_CHANGED', 'The students or subjects of this section have changed. Refresh the page.')
        const changed = [...new Set([...now, ...want])].filter((id) => now.has(id) !== want.has(id))
        if (!changed.length) continue
        for (const id of changed) await this.repo.setElective(q, ctx.schoolId, batchId, c.studentId, id, want.has(id))
        await audit(q, ctx, 'changed', 'electives', c.studentId, { name: s.name, section: b.section, electives: names(now) }, { electives: names(want) })
      }
    })
  }

  /** Opens in Excel. */
  exportCsv(ctx: SchoolCtx) {
    return this.db.tx(ctx, async (q) => {
      const fields = await this.form(q, isAdmin(ctx))
      const rows = await this.repo.export(q, this.ownOnly(ctx))
      const head = ['Admission number', 'First name', 'Last name', 'Class', 'Section', 'Year', 'Phone', 'Email', 'Address', 'Joining date', ...fields.map((f) => f.label)]
      const lines = rows.map((r) => [r.admission_no, r.first_name, r.last_name, r.class, r.section, r.year, r.phone?.slice(3), r.email, r.address, r.joined_on, ...fields.map((f) => r.details[f.key])])
      await audit(q, ctx, 'exported', 'student list', ctx.schoolId, null, { students: rows.length })
      return csv([head, ...lines])
    })
  }

  private async present(q: Tx, id: string) {
    const s = await this.repo.find(q, id)
    if (!s) throw notFound('student')
    if (s.exited_on) throw new AppError(409, 'HAS_LEFT', `${s.name} has left the school.`)
    return s
  }
  private async openBatch(q: Tx, ctx: SchoolCtx, id: string) {
    const b = await this.repo.batch(q, id)
    if (!b) throw notFound('section')
    if (b.status === 'passed') throw new AppError(409, 'BATCH_CLOSED', 'This year is over, so its sections cannot be changed.')
    if (ctx.access.students !== 'edit' && ctx.owns.includes('students') && b.class_teacher_id !== ctx.staffId) throw new AppError(403, 'NOT_ALLOWED', 'Only the class teacher or the office can do this.')
    if (ctx.access.students !== 'edit' && !ctx.owns.includes('students')) throw new AppError(403, 'NOT_ALLOWED', 'Your role can see students but not change them.')
    return b
  }
  /** Joining before the year began counts from the first day of the year. */
  private firstDay(batch: Row, joined: string) {
    if (joined > batch.ends_on) throw new AppError(400, 'INVALID_INPUT', 'This day is after the section’s year ends.', { joinedOn: 'After the year ends.', from: 'After the year ends.' })
    return joined < batch.starts_on ? (batch.starts_on as string) : joined
  }
}
