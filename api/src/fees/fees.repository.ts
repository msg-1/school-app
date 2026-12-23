import { Injectable } from '@nestjs/common'
import { HEADLINE, NAMES, type Row, TODAY, type Tx } from '../common/db.js'
import { plan } from './plan.js'

export type Instalment = { id?: string | null; dueOn: string; amountPaise: number }

/** Nothing has been paid or taken off, so the charge may still follow the fee structure. */
const UNTOUCHED = `not exists (select 1 from fee_reductions x where x.student_fee_id = f.id and x.reversed_on is null)
  and not exists (select 1 from payment_allocations a join payments p on p.id = a.payment_id where a.student_fee_id = f.id and p.reversed_on is null)
  and not exists (select 1 from student_fees l where l.late_for = f.id and not l.is_cancelled)`

/** Nothing has been paid. For a bus month that is no longer used, a discount alone does not keep it owed. */
const UNPAID = `not exists (select 1 from payment_allocations a join payments p on p.id = a.payment_id where a.student_fee_id = f.id and p.reversed_on is null)
  and not exists (select 1 from student_fees l where l.late_for = f.id and not l.is_cancelled)`

/**
 * One charge for each month a student ($1) uses the bus, for every year still open. $2 says how a month begun part-way is charged.
 * When the stop changes during a month, the earlier stop's fee covers that month.
 * With another stop for the way home, the dearer of the two both-way fees applies.
 */
const WANTED_BUS = `select distinct on (r.student_id, m.month) r.student_id, m.month, y.id as year_id, p.batch_id, greatest(m.month + 9, r.from_date) as due_on,
    (round(k.price * case when date_trunc('month', r.from_date::timestamp)::date <> m.month then 1
      when $2 = 'half' then case when extract(day from r.from_date) > 15 then 0.5 else 1 end
      when $2 = 'day' then (d.days - extract(day from r.from_date) + 1) / d.days else 1 end / 100) * 100)::bigint as amount_paise
  from riders r join stops s on s.id = r.stop_id left join stops h on h.id = r.drop_stop_id join academic_years y on y.status <> 'passed'
  join lateral (select min(e.from_date) as since, (array_agg(e.batch_id order by e.from_date desc))[1] as batch_id from enrolments e join batches b on b.id = e.batch_id where e.student_id = r.student_id and b.year_id = y.id) p on p.batch_id is not null
  cross join lateral (select g::date as month from generate_series(date_trunc('month', greatest(r.from_date, y.starts_on, p.since)::timestamp), least(r.to_date, y.ends_on)::timestamp, interval '1 month') g) m
  cross join lateral (select extract(day from m.month + interval '1 month' - interval '1 day') as days) d
  cross join lateral (select case r.mode when 'both' then greatest(s.monthly_paise, h.monthly_paise) else s.one_way_paise end as price) k
  where r.student_id = any($1) order by r.student_id, m.month, r.from_date`

@Injectable()
export class FeesRepository {
  /** Holds these students, so that two people cannot change the same student's money at once. Always in the same order, so nobody waits forever. */
  lock(q: Tx, studentIds: string[]) {
    return q.rows('select id from students where id = any($1) order by id for update', [studentIds])
  }

  /**
   * Whoever changes fees, sections or bus stops takes turns, one school at a time. Call it first in the transaction:
   * without it, someone moved and a fee changed in the same second would each miss the other.
   */
  turn(q: Tx) {
    return q.rows(`select pg_advisory_xact_lock(hashtextextended('fees' || current_school(), 0))`)
  }
  /** Late fees that only the cancelled payment ($1) paid for. */
  dropLateOf(q: Tx, paymentId: string) {
    return q.rows(`update student_fees f set is_cancelled = true where f.late_for is not null and not f.is_cancelled and f.id in (select student_fee_id from payment_allocations where payment_id = $1) and ${UNTOUCHED}`, [paymentId])
  }

  /**
   * Makes each student's charges match their section's fee structure and their bus use. Safe to run any number of times.
   * Call it after anything that changes a structure, a student's section or their stop.
   * Bus fees for months before `busFrom` stay as they are, charged or not. It starts as this month.
   */
  async sync(q: Tx, studentIds: string[], rules: { joinMidYear: string; busPartMonth: string }, busFrom: string | null = null) {
    const wholeYear = rules.joinMidYear === 'all'
    await this.lock(q, studentIds)
    // The school's rule for late joiners is written down once. Changing it later never bills those who are already here.
    await q.rows('update enrolments set whole_year = $2 where student_id = any($1) and to_date is null and whole_year is null', [studentIds, wholeYear])
    await this.syncFees(q, studentIds)
    // Someone moved up by mistake and put back owes nothing for the coming year.
    await q.rows(
      `update student_fees f set is_cancelled = true from academic_years y
       where y.id = f.year_id and y.status = 'future' and f.student_id = any($1) and not f.is_cancelled and f.late_for is null and f.bus_month is null
         and not exists (select 1 from enrolments e join batches b on b.id = e.batch_id where e.student_id = f.student_id and b.year_id = f.year_id) and ${UNTOUCHED}`,
      [studentIds],
    )
    await q.rows(
      `with wanted as (${WANTED_BUS})
       update student_fees f set is_cancelled = true from academic_years y
       where f.student_id = any($1) and f.bus_month is not null and not f.is_cancelled and y.id = f.year_id and y.status <> 'passed'
         and not exists (select 1 from wanted w where w.student_id = f.student_id and w.month = f.bus_month and (w.amount_paise > 0 or f.bus_month < date_trunc('month', coalesce($3::date, ${TODAY})::timestamp)::date)) and ${UNPAID}`,
      [studentIds, rules.busPartMonth, busFrom],
    )
    await q.rows(
      `with wanted as (${WANTED_BUS})
       insert into student_fees as f (school_id, student_id, year_id, batch_id, bus_month, name, due_on, amount_paise)
       select current_school(), w.student_id, w.year_id, w.batch_id, w.month, 'Bus, ' || to_char(w.month, 'FMMonth YYYY'), w.due_on, w.amount_paise from wanted w where w.amount_paise > 0 and w.month >= date_trunc('month', coalesce($3::date, ${TODAY})::timestamp)::date
       on conflict (student_id, bus_month) do update set year_id = excluded.year_id, batch_id = excluded.batch_id, due_on = excluded.due_on, is_cancelled = false,
         amount_paise = case when ${UNTOUCHED} then excluded.amount_paise else f.amount_paise end
       where ${UNPAID}`,
      [studentIds, rules.busPartMonth, busFrom],
    )
  }
  /** Charges for the fees of the open enrolment's year. `plan` decides, one student and fee at a time. */
  private async syncFees(q: Tx, studentIds: string[]) {
    const stays = Map.groupBy(await q.rows(
      `select e.student_id, e.batch_id, e.from_date, e.to_date, coalesce(e.whole_year, false) as whole_year, y.id as year_id, y.starts_on
       from enrolments o join batches ob on ob.id = o.batch_id join academic_years y on y.id = ob.year_id join students c on c.id = o.student_id and c.exited_on is null
       join enrolments e on e.student_id = o.student_id join batches b on b.id = e.batch_id and b.year_id = y.id
       where o.to_date is null and o.student_id = any($1) order by e.from_date, e.to_date nulls last`, [studentIds]), (r) => r.student_id as string)
    const dues = Map.groupBy(await q.rows(
      `select c.id as student_id, lower(i.name) as key, i.name, n.id, n.due_on, n.amount_paise
       from enrolments e join students c on c.id = e.student_id and c.exited_on is null join batches b on b.id = e.batch_id join academic_years y on y.id = b.year_id
       join fee_items i on i.batch_id = b.id join fee_instalments n on n.item_id = i.id
       where e.to_date is null and e.student_id = any($1)
         and case i.applies when 'all' then true
           when 'new' then c.joined_on >= y.starts_on - 180 and not exists (
             select 1 from enrolments o join batches ob on ob.id = o.batch_id join academic_years oy on oy.id = ob.year_id where o.student_id = c.id and oy.starts_on < y.starts_on)
           else exists (select 1 from fee_item_students z where z.item_id = i.id and z.student_id = c.id) end`, [studentIds]), (r) => r.student_id as string)
    const charges = Map.groupBy(await q.rows(
      `select f.student_id, lower(f.name) as key, f.year_id, f.id, f.instalment_id, f.part, f.batch_id, f.due_on, f.amount_paise, f.of_paise, f.covers, f.is_cancelled, not (${UNTOUCHED}) as touched
       from student_fees f where f.student_id = any($1) and f.late_for is null and f.bus_month is null order by f.created_at, f.id`, [studentIds]), (r) => r.student_id as string)

    const cancel: string[] = []
    const rows: Row[] = []
    for (const [studentId, list] of stays) {
      const now = list.at(-1)!
      const mine = (charges.get(studentId) ?? []).filter((c) => c.year_id === now.year_id)
      const due = dues.get(studentId) ?? []
      for (const key of new Set([...mine, ...due].map((x) => x.key as string))) {
        const fee = due.filter((d) => d.key === key)
        const p = plan({
          yearStart: now.starts_on,
          stays: list.map((s) => ({ from: s.from_date, to: s.to_date, batchId: s.batch_id, wholeYear: s.whole_year })),
          dues: fee.map((d) => ({ id: d.id, dueOn: d.due_on, amount: d.amount_paise })),
          charges: mine.filter((c) => c.key === key).map((c) => ({
            id: c.id, instalmentId: c.instalment_id, part: c.part, batchId: c.batch_id, dueOn: c.due_on, amount: c.amount_paise, of: c.of_paise ?? c.amount_paise, covers: c.covers, isCancelled: c.is_cancelled, touched: c.touched,
          })),
        })
        cancel.push(...p.cancel)
        rows.push(...p.charge.map((c) => ({ ...c, studentId, yearId: now.year_id, batchId: now.batch_id, name: fee[0]!.name })))
      }
    }
    if (cancel.length) await q.rows('update student_fees set is_cancelled = true where id = any($1)', [cancel])
    const json = (l: Row[]) => [JSON.stringify(l)]
    const cols = `(id uuid, "studentId" uuid, "yearId" uuid, "batchId" uuid, "instalmentId" uuid, part int, name text, "dueOn" date, amount bigint, "of" bigint, covers float8)`
    const [kept, added] = [rows.filter((r) => r.id), rows.filter((r) => !r.id)]
    if (kept.length)
      await q.rows(
        `update student_fees f set name = x.name, due_on = x."dueOn", amount_paise = x.amount, of_paise = x."of", covers = x.covers, batch_id = x."batchId", is_cancelled = false from jsonb_to_recordset($1::jsonb) x ${cols}
         where f.id = x.id and (f.name, f.due_on, f.amount_paise, f.of_paise, f.covers, f.batch_id, f.is_cancelled) is distinct from (x.name, x."dueOn", x.amount, x."of", x.covers, x."batchId", false)`, json(kept))
    if (added.length)
      await q.rows(
        `insert into student_fees (school_id, student_id, year_id, batch_id, instalment_id, part, name, due_on, amount_paise, of_paise, covers)
         select current_school(), x."studentId", x."yearId", x."batchId", x."instalmentId", x.part, x.name, x."dueOn", x.amount, x."of", x.covers from jsonb_to_recordset($1::jsonb) x ${cols}`, json(added))
  }
  /** Fees of the section that this student is charged less for than someone who was there all year. The office decides whether to add the rest. */
  differences(q: Tx, studentId: string) {
    return q.rows<{ name: string; charged: number; full: number }>(
      `select i.name, c.charged, t.full from enrolments e join batches b on b.id = e.batch_id join academic_years y on y.id = b.year_id join fee_items i on i.batch_id = b.id and i.applies = 'all'
       cross join lateral (select sum(n.amount_paise)::bigint as full from fee_instalments n where n.item_id = i.id) t
       cross join lateral (select coalesce(sum(f.amount_paise), 0)::bigint as charged from student_fees f where f.student_id = e.student_id and f.year_id = b.year_id and not f.is_cancelled and f.late_for is null and f.bus_month is null and lower(f.name) = lower(i.name)) c
       where e.student_id = $1 and e.to_date is null and c.charged < t.full
         and exists (select 1 from enrolments o join batches ob on ob.id = o.batch_id where o.student_id = e.student_id and ob.year_id = b.year_id and o.from_date < e.from_date and o.batch_id <> e.batch_id)
       order by i.name`, [studentId])
  }
  /** When a student leaves, fees due after their last day are dropped unless something was already paid. */
  dropAfter(q: Tx, studentId: string, lastDay: string) {
    return q.rows(`update student_fees f set is_cancelled = true where f.student_id = $1 and f.due_on > $2 and not f.is_cancelled and case when f.bus_month is null then ${UNTOUCHED} else ${UNPAID} end`, [studentId, lastDay])
  }
  async studentsIn(q: Tx, batchIds: string[]) {
    return (await q.rows<{ student_id: string }>('select student_id from enrolments where to_date is null and batch_id = any($1)', [batchIds])).map((r) => r.student_id)
  }

  batches(q: Tx) {
    return q.rows(
      `select b.id, t.name || ' ' || b.name as section, b.standard_id, b.year_id, y.name as year, y.status, y.starts_on, y.ends_on,
         (select count(*)::int from enrolments e where e.batch_id = b.id and e.to_date is null) as students,
         ${NAMES('c')} as course_names, t.other_names, (select count(*)::int from fee_items i where i.batch_id = b.id) as items,
         coalesce(m.charged, 0)::bigint as charged_paise, coalesce(m.paid, 0)::bigint as paid_paise, coalesce(m.reduced, 0)::bigint as reduced_paise,
         coalesce(m.due, 0)::bigint as due_paise, coalesce(m.overdue, 0)::bigint as overdue_paise
       from batches b join standards t on t.id = b.standard_id join courses c on c.id = t.course_id join academic_years y on y.id = b.year_id and y.status <> 'passed'
       left join (select f.batch_id, sum(f.amount_paise) as charged, sum(f.paid_paise) as paid, sum(f.reduced_paise) as reduced, sum(f.due_paise) as due,
                    sum(f.due_paise) filter (where f.due_on < ${TODAY}) as overdue from fee_balances f group by 1) m on m.batch_id = b.id
       order by y.starts_on, c.position, t.position, b.name`,
    )
  }
  items(q: Tx, batchId: string) {
    return q.rows(
      `select i.id, i.name, i.applies, coalesce((select sum(n.amount_paise) from fee_instalments n where n.item_id = i.id), 0)::bigint as total_paise,
         coalesce((select jsonb_agg(jsonb_build_object('id', n.id, 'dueOn', n.due_on, 'amountPaise', n.amount_paise) order by n.due_on) from fee_instalments n where n.item_id = i.id), '[]') as instalments
       from fee_items i where i.batch_id = $1 order by i.applies, lower(i.name)`,
      [batchId],
    )
  }
  item(q: Tx, id: string) {
    return q.one('select i.*, y.status, y.starts_on, y.ends_on from fee_items i join batches b on b.id = i.batch_id join academic_years y on y.id = b.year_id where i.id = $1 for update of i', [id])
  }
  async addItem(q: Tx, schoolId: string, batchId: string, name: string, applies: string) {
    return (await q.one<{ id: string }>('insert into fee_items (school_id, batch_id, name, applies) values ($1, $2, $3, $4) returning id', [schoolId, batchId, name, applies]))!.id
  }
  /** Charges already made take the new name too, so that `sync` knows them again. Receipts keep the name they were printed with. */
  async updateItem(q: Tx, i: Row, name: string, applies: string) {
    await q.rows('update fee_items set name = $2, applies = $3 where id = $1', [i.id, name, applies])
    if (i.name !== name)
      await q.rows(
        `update student_fees f set name = $3 from batches b where b.id = $1 and f.year_id = b.year_id and lower(f.name) = lower($2) and f.late_for is null and f.bus_month is null
           and (f.batch_id = b.id or f.student_id in (select student_id from enrolments where batch_id = b.id and to_date is null))`,
        [i.batch_id, i.name, name],
      )
  }
  removeItem(q: Tx, id: string) {
    return q.rows('delete from fee_items where id = $1', [id])
  }
  /**
   * With the same number of instalments, the first stays the first, and so on, so what was charged follows new days and amounts, and what was paid stays as it was.
   * With another number they are made again, and `plan` compares how much of the year each covers.
   */
  async setInstalments(q: Tx, schoolId: string, itemId: string, list: Instalment[]) {
    const [days, amounts] = [list.map((x) => x.dueOn), list.map((x) => x.amountPaise)]
    const old = await q.rows<{ id: string }>('select id from fee_instalments where item_id = $1 order by due_on', [itemId])
    if (old.length !== list.length) {
      await q.rows('delete from fee_instalments where item_id = $1', [itemId])
      return q.rows('insert into fee_instalments (school_id, item_id, due_on, amount_paise) select $1, $2, * from unnest($3::date[], $4::bigint[])', [schoolId, itemId, days, amounts])
    }
    // Out of the way first, because no two may have the same day in between.
    await q.rows(`update fee_instalments set due_on = due_on - 100000 where item_id = $1`, [itemId])
    return q.rows(
      `update fee_instalments n set due_on = x.due_on, amount_paise = x.amount_paise from unnest($1::uuid[]) with ordinality o (id, k)
       join (select *, row_number() over (order by due_on) as k from unnest($2::date[], $3::bigint[]) v (due_on, amount_paise)) x on x.k = o.k where n.id = o.id`,
      [old.map((x) => x.id), days, amounts],
    )
  }
  setChosen(q: Tx, schoolId: string, itemId: string, studentId: string, on: boolean) {
    return on
      ? q.rows('insert into fee_item_students values ($1, $2, $3) on conflict do nothing', [schoolId, itemId, studentId])
      : q.rows('delete from fee_item_students where item_id = $1 and student_id = $2', [itemId, studentId])
  }
  chosen(q: Tx, studentId: string) {
    return q.rows(
      `select i.id, i.name, (select sum(n.amount_paise) from fee_instalments n where n.item_id = i.id)::bigint as total_paise,
         exists (select 1 from fee_item_students z where z.item_id = i.id and z.student_id = $1) as is_on
       from fee_items i join enrolments e on e.batch_id = i.batch_id and e.student_id = $1 and e.to_date is null where i.applies = 'chosen' order by lower(i.name)`,
      [studentId],
    )
  }

  /** Everything charged to a student, oldest first. */
  charges(q: Tx, studentId: string) {
    return q.rows(
      `select f.id, f.name, f.due_on, f.amount_paise, f.reduced_paise, f.paid_paise, f.due_paise, f.late_for, y.name as year,
         exists (select 1 from student_fees l where l.late_for = f.id and not l.is_cancelled) as has_late
       from fee_balances f join academic_years y on y.id = f.year_id where f.student_id = $1 order by f.due_on, f.name, f.id`,
      [studentId],
    )
  }
  charge(q: Tx, id: string) {
    return q.one('select f.*, c.first_name, c.last_name from fee_balances f join students c on c.id = f.student_id where f.id = $1', [id])
  }
  async addLate(q: Tx, forId: string, dueOn: string, amount: number) {
    return (await q.one<{ id: string }>(
      `insert into student_fees (school_id, student_id, year_id, batch_id, late_for, name, due_on, amount_paise)
       select school_id, student_id, year_id, batch_id, id, 'Late fee: ' || name, $2, $3 from student_fees where id = $1
       on conflict (late_for) do update set name = excluded.name, due_on = excluded.due_on, amount_paise = excluded.amount_paise, is_cancelled = false where student_fees.is_cancelled
       returning id`,
      [forId, dueOn, amount],
    ))!.id
  }
  async dueOf(q: Tx, studentId: string) {
    return (await q.one<{ due: number }>('select coalesce(sum(due_paise), 0)::bigint as due from fee_balances where student_id = $1', [studentId]))!.due
  }
  /** Students who owe something: past the due date only, or everything still to pay. */
  dues(q: Tx, batchId: string | null, overdueOnly: boolean) {
    return q.rows(
      `select c.id, trim(c.first_name || ' ' || c.last_name) as name, c.admission_no, c.phone, c.exited_on, t.name || ' ' || b.name as section, ${HEADLINE('o', 't')} as headline,
         sum(f.due_paise)::bigint as due_paise, coalesce(sum(f.due_paise) filter (where f.due_on < ${TODAY}), 0)::bigint as overdue_paise,
         min(f.due_on) filter (where f.due_paise > 0) as since
       from fee_balances f join students c on c.id = f.student_id left join enrolments e on e.student_id = c.id and e.to_date is null
       left join batches b on b.id = e.batch_id left join standards t on t.id = b.standard_id left join courses o on o.id = t.course_id
       where $1::uuid is null or e.batch_id = $1 group by c.id, o.id, t.id, b.id
       having case when $2 then coalesce(sum(f.due_paise) filter (where f.due_on < ${TODAY}), 0) else sum(f.due_paise) end > 0
       order by o.position, t.position, b.name, lower(c.first_name), c.id`,
      [batchId, overdueOnly],
    )
  }

  reductions(q: Tx, studentId: string) {
    return q.rows(
      `select r.id, r.kind, r.amount_paise, r.reason, r.given_on, r.reversed_on, r.reverse_reason, f.name, f.due_on, trim(s.first_name || ' ' || s.last_name) as given_by
       from fee_reductions r join student_fees f on f.id = r.student_fee_id left join staff s on s.user_id = r.given_by and s.school_id = r.school_id
       where f.student_id = $1 order by r.created_at desc, f.due_on`,
      [studentId],
    )
  }
  async discounted(q: Tx, chargeId: string) {
    return (await q.one<{ total: number }>(`select coalesce(sum(amount_paise), 0)::bigint as total from fee_reductions where student_fee_id = $1 and kind = 'discount' and reversed_on is null`, [chargeId]))!.total
  }
  addReduction(q: Tx, schoolId: string, chargeId: string, kind: string, amount: number, reason: string, userId: string) {
    return q.rows(`insert into fee_reductions (school_id, student_fee_id, kind, amount_paise, reason, given_on, given_by) values ($1, $2, $3, $4, $5, ${TODAY}, $6)`, [schoolId, chargeId, kind, amount, reason, userId])
  }
  reduction(q: Tx, id: string) {
    return q.one('select r.*, f.student_id, f.name from fee_reductions r join student_fees f on f.id = r.student_fee_id where r.id = $1', [id])
  }
  /** Works once only: the second person to press the button gets nothing back. */
  reverse(q: Tx, table: 'payments' | 'fee_reductions' | 'expenses', id: string, userId: string, reason: string) {
    return q.one(`update ${table} set reversed_on = ${TODAY}, reversed_by = $2, reverse_reason = $3 where id = $1 and reversed_on is null returning id`, [id, userId, reason])
  }

  payments(q: Tx, studentId: string) {
    return q.rows(
      `select p.id, p.receipt_no, p.amount_paise, p.mode, p.paid_on, p.reference, p.reversed_on, p.reverse_reason from payments p where p.student_id = $1 order by p.paid_on desc, p.seq desc`,
      [studentId],
    )
  }
  payment(q: Tx, id: string) {
    return q.one(
      `select p.id, p.student_id, p.receipt_no, p.amount_paise, p.mode, p.paid_on, p.reference, p.receipt, p.reversed_on, p.reverse_reason, trim(s.first_name || ' ' || s.last_name) as received_by
       from payments p left join staff s on s.user_id = p.received_by and s.school_id = p.school_id where p.id = $1`,
      [id],
    )
  }
  byRequest(q: Tx, key: string) {
    return q.one('select id, student_id, amount_paise, receipt_no from payments where request_key = $1', [key])
  }
  /** Receipt numbers have no gaps, and none is given twice, even when a student is deleted with their cancelled receipts. Payments wait for each other here. */
  async nextSeq(q: Tx, schoolId: string) {
    return (await q.one<{ last: number }>('insert into receipt_numbers as r (school_id, last) values ($1, 1) on conflict (school_id) do update set last = r.last + 1 returning last', [schoolId]))!.last
  }
  async addPayment(q: Tx, p: Row) {
    return (await q.one<{ id: string }>(
      `insert into payments (school_id, student_id, amount_paise, mode, paid_on, reference, seq, receipt_no, receipt, request_key, received_by)
       values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11) returning id`,
      [p.schoolId, p.studentId, p.amountPaise, p.mode, p.paidOn, p.reference, p.seq, p.receiptNo, JSON.stringify(p.receipt), p.requestKey, p.userId],
    ))!.id
  }
  allocate(q: Tx, schoolId: string, paymentId: string, studentId: string, parts: { chargeId: string; amountPaise: number }[]) {
    return q.rows('insert into payment_allocations select $1, $2, $3, * from unnest($4::uuid[], $5::bigint[])', [schoolId, paymentId, studentId, parts.map((p) => p.chargeId), parts.map((p) => p.amountPaise)])
  }
  school(q: Tx) {
    return q.one('select name, registration_no, phone, email, address from schools where id = current_school()')
  }
  async today(q: Tx) {
    return (await q.one<{ today: string }>(`select ${TODAY} as today`))!.today
  }
  /** The academic year a day falls in, for receipt numbers. */
  async yearOf(q: Tx, date: string) {
    return (await q.one<{ name: string }>(`select name from academic_years order by ($1::date between starts_on and ends_on) desc, (status = 'current') desc limit 1`, [date]))?.name ?? ''
  }
}
