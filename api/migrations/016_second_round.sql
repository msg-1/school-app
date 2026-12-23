-- Each charge remembers the yearly total it was a part of, and which part of its instalment it covers.
-- So a fee that is renamed, split in another way or changed with the section is never charged twice. See api/src/fees/plan.ts.
alter table student_fees add of_paise bigint check (of_paise > 0), add covers float8 not null default 1, add part int not null default 0;
update student_fees f set of_paise = greatest(f.amount_paise, coalesce(
    (select sum(k.amount_paise) from fee_instalments n join fee_instalments k on k.item_id = n.item_id where n.id = f.instalment_id),
    (select sum(o.amount_paise) from student_fees o where o.student_id = f.student_id and o.year_id = f.year_id and o.batch_id = f.batch_id and lower(o.name) = lower(f.name) and o.late_for is null and o.bus_month is null)))
  where f.late_for is null and f.bus_month is null;
alter table student_fees drop constraint student_fees_student_id_instalment_id_key;
create unique index student_fees_part on student_fees (student_id, instalment_id, part) where instalment_id is not null;

-- Whoever joined before 015 keeps the rule their school had when this ran.
update enrolments e set whole_year = coalesce((select s.value = '"all"'::jsonb from settings s where s.school_id = e.school_id and s.key = 'joinMidYear'
    and s.effective_from <= (now() at time zone 'Asia/Kolkata')::date order by s.effective_from desc, s.id desc limit 1), false)
  where e.whole_year is null;

-- A save whose answer was lost on the way is sent again with the same key. The key is stored with the first save, so the second changes nothing.
create table request_keys (
  key uuid primary key,
  user_id uuid not null references users on delete cascade,
  created_at timestamptz not null default now()
);
create index on request_keys (created_at);
grant select, insert, update, delete on request_keys to school_app;

-- Shared means used at another school now, not once in the past.
create or replace function user_is_shared(uid uuid, sid uuid) returns boolean
  language sql stable security definer set search_path = public, pg_temp
  as $$ select exists (select 1 from users where id = uid and is_platform_owner) or exists (select 1 from member_schools(uid) m where m.id <> sid) $$;

-- Deleting a student also clears their alerts and what the audit log kept of their details. That they were deleted, by whom and when stays.
create or replace function delete_student(student uuid) returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare
  people uuid[];
begin
  if not exists (select 1 from students where id = student and school_id = current_school() for update)
    or exists (select 1 from payments where student_id = student and reversed_on is null) then raise exception 'this student cannot be deleted'; end if;
  select array_agg(user_id) into people from (
    select g.user_id from guardian_students l join guardians g on g.id = l.guardian_id where l.student_id = student union select user_id from students where id = student and user_id is not null) x;
  delete from notifications where school_id = current_school() and (link like '%' || student || '%' or ref like '%' || student || '%'
    or (type = 'diary' and ref in (select id::text from diary_messages where student_id = student))
    or (type = 'leave' and ref in (select id::text from leave_notices where student_id = student))
    or (type like 'payment%' and ref in (select id::text from payments where student_id = student)));
  update audit_log set before = null, after = null where school_id = current_school() and entity_id = student::text;
  delete from fee_reductions where student_fee_id in (select id from student_fees where student_id = student);
  perform delete_where('student_id', student);
  delete from students where id = student;
  delete from guardians g where g.school_id = current_school() and g.user_id = any (people) and not exists (select 1 from guardian_students where guardian_id = g.id);
  delete from password_requests r where r.school_id = current_school() and r.user_id = any (people) and not exists (select 1 from member_schools(r.user_id) m where m.id = r.school_id);
  perform forget_logins(people);
end $$;

create or replace function delete_staff(member uuid) returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare
  person uuid;
begin
  select user_id into person from staff where id = member and school_id = current_school() for update;
  if person is null or exists (select 1 from staff_roles where staff_id = member and role = 'admin') then raise exception 'this staff member cannot be deleted'; end if;
  update batches set class_teacher_id = null where class_teacher_id = member;
  update batch_subjects set teacher_id = null where teacher_id = member;
  update vehicles set driver_id = null where driver_id = member;
  update vehicles set attendant_id = null where attendant_id = member;
  update route_days set driver_id = null where driver_id = member;
  update route_days set attendant_id = null where attendant_id = member;
  update expenses set note = concat_ws(', ', nullif(note, ''), 'salary for ' || salary_month), staff_id = null, salary_month = null where staff_id = member;
  delete from staff_attendance where staff_id = member;
  delete from staff where id = member;
  delete from password_requests r where r.school_id = current_school() and r.user_id = person and not exists (select 1 from member_schools(person) m where m.id = r.school_id);
  perform forget_logins(array[person]);
end $$;

-- A remark that was typed and never published goes with its exam.
grant delete on report_cards to school_app;
create policy only_drafts on report_cards as restrictive for delete using (published_at is null and data is null);
