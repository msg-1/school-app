-- The platform owner can pause a school, for example until it pays. Its people then cannot use it, and its records stay.
alter table schools add is_on boolean not null default true, add paused_at timestamptz,
  add pause_reason text check (pause_reason in ('payment', 'asked', 'other')),
  add constraint paused_with_reason check (is_on = (pause_reason is null) and is_on = (paused_at is null));

-- A login used at two schools may be reset by neither alone. A school asks, and the platform owner allows it.
create table password_requests (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references schools,
  user_id uuid not null references users,
  -- Empty when the head of the school asked for themselves, from the login page.
  asked_by uuid references users,
  asked_at timestamptz not null default now(),
  status text not null default 'waiting' check (status in ('waiting', 'approved', 'refused', 'done')),
  decided_by uuid references users,
  decided_at timestamptz
);
create unique index password_requests_open on password_requests (school_id, user_id) where status in ('waiting', 'approved');
create index on password_requests (user_id);
alter table password_requests enable row level security;
create policy one_school on password_requests using (school_id = current_school()) with check (school_id = current_school());
create policy platform_reads on password_requests for select using (current_setting('app.platform', true) = 'on');
grant select, insert on password_requests to school_app;
grant update (status, decided_by, decided_at) on password_requests to school_app;
revoke delete on password_requests from school_app;

-- Every school a person belongs to now, paused ones too.
create function member_schools(uid uuid) returns table (id uuid, name text, is_on boolean, pause_reason text, is_head boolean)
  language sql stable security definer set search_path = public
  as $$ select s.id, s.name, s.is_on, s.pause_reason,
          exists (select 1 from staff t join staff_roles r on r.staff_id = t.id and r.role = 'admin' where t.school_id = s.id and t.user_id = uid and t.is_active)
        from schools s where
          exists (select 1 from staff t where t.school_id = s.id and t.user_id = uid and t.is_active)
          or exists (select 1 from guardians g join guardian_students l on l.guardian_id = g.id join students c on c.id = l.student_id
                     where g.school_id = s.id and g.user_id = uid and c.exited_on is null)
          or exists (select 1 from students c where c.school_id = s.id and c.user_id = uid and c.login_on and c.exited_on is null)
        order by s.name $$;
create or replace function user_schools(uid uuid) returns table (id uuid, name text)
  language sql stable security definer set search_path = public
  as $$ select m.id, m.name from member_schools(uid) m where m.is_on order by m.name $$;

create or replace function update_link_target(hash text) returns table (school_id uuid, student_id uuid)
  language sql stable security definer set search_path = public
  as $$ select l.school_id, l.student_id from update_links l join schools s on s.id = l.school_id and s.is_on where l.token_hash = hash and l.expires_at > now() $$;

-- The platform owner may open any school, and then has the access of its head. A paused school is open to nobody else.
create or replace function session_context(hash text) returns table (
    user_id uuid, must_change_password boolean, is_platform_owner boolean,
    school_id uuid, staff_id uuid, guardian_id uuid, student_id uuid, roles text[], overrides jsonb, modules jsonb)
  language sql stable security definer set search_path = public
  as $$
    select u.id, u.must_change_password, u.is_platform_owner, coalesce(t.school_id, g.school_id, c.school_id, case when u.is_platform_owner then k.id end), t.id, g.id, c.id,
      case when u.is_platform_owner and k.id is not null then array['admin'] else coalesce((select array_agg(r.role) from staff_roles r where r.staff_id = t.id), '{}') end,
      coalesce((select jsonb_agg(jsonb_build_object('role', p.role, 'area', p.area, 'access', p.access))
                from role_permissions p where p.school_id = t.school_id), '[]'),
      (select v.value from settings v where v.school_id = k.id and v.key = 'modules'
         and v.effective_from <= (now() at time zone 'Asia/Kolkata')::date order by v.effective_from desc, v.id desc limit 1)
    from sessions s join users u on u.id = s.user_id
    left join schools k on k.id = s.active_school_id and (k.is_on or u.is_platform_owner)
    left join staff t on t.user_id = u.id and t.school_id = k.id and t.is_active
    left join guardians g on g.user_id = u.id and g.school_id = k.id and exists (
      select 1 from guardian_students l join students x on x.id = l.student_id where l.guardian_id = g.id and x.exited_on is null)
    left join students c on c.user_id = u.id and c.school_id = k.id and c.login_on and c.exited_on is null
    where s.token_hash = hash and s.expires_at > now()
  $$;

-- Deleting for good. The app itself has no right to delete these rows, so it can only do it through the three functions below.
create table deleted_schools (
  id uuid primary key,
  name text not null,
  deleted_by uuid not null references users,
  deleted_at timestamptz not null default now()
);

-- Clears every table that has this column. Tables that others still point to are tried again after those.
create function delete_where(col text, val uuid) returns void language plpgsql security definer set search_path = public as $$
declare
  t text;
  again boolean;
begin
  for pass in 1..20 loop
    again := false;
    for t in select c.relname from pg_class c join pg_attribute a on a.attrelid = c.oid and a.attname = col
             where c.relkind = 'r' and c.relnamespace = 'public'::regnamespace order by c.oid desc loop
      begin
        execute format('delete from %I where %I = $1', t, col) using val;
      exception when foreign_key_violation then again := true;
      end;
    end loop;
    exit when not again;
  end loop;
end $$;

-- A login that no school uses any more loses its phone, email, name and password. The row stays, because old records point to it.
create function forget_logins(ids uuid[]) returns void language plpgsql security definer set search_path = public as $$
declare
  gone uuid[];
begin
  select array_agg(u.id) into gone from users u where u.id = any (ids) and not u.is_platform_owner
    and not exists (select 1 from staff where user_id = u.id) and not exists (select 1 from guardians where user_id = u.id) and not exists (select 1 from students where user_id = u.id);
  delete from sessions where user_id = any (gone);
  delete from notifications where user_id = any (gone);
  delete from password_requests where user_id = any (gone);
  update users set email = null, phone = null, username = 'deleted-' || id, password_hash = '' where id = any (gone);
end $$;

create function delete_school(sid uuid, by_user uuid) returns void language plpgsql security definer set search_path = public as $$
declare
  people uuid[];
begin
  if not exists (select 1 from schools where id = sid and not is_on for update) then raise exception 'only a paused school can be deleted'; end if;
  select array_agg(user_id) into people from (
    select user_id from staff where school_id = sid union select user_id from guardians where school_id = sid union select user_id from students where school_id = sid and user_id is not null) x;
  insert into deleted_schools (id, name, deleted_by) select id, name, by_user from schools where id = sid;
  -- Someone who works at another school too stays logged in.
  update sessions set active_school_id = null where active_school_id = sid;
  perform delete_where('school_id', sid);
  delete from schools where id = sid;
  perform forget_logins(people);
end $$;

create function delete_student(student uuid) returns void language plpgsql security definer set search_path = public as $$
declare
  people uuid[];
begin
  if not exists (select 1 from students where id = student and school_id = current_school() for update)
    or exists (select 1 from payments where student_id = student and reversed_on is null) then raise exception 'this student cannot be deleted'; end if;
  select array_agg(user_id) into people from (
    select g.user_id from guardian_students l join guardians g on g.id = l.guardian_id where l.student_id = student union select user_id from students where id = student and user_id is not null) x;
  delete from fee_reductions where student_fee_id in (select id from student_fees where student_id = student);
  perform delete_where('student_id', student);
  delete from students where id = student;
  delete from guardians g where g.school_id = current_school() and g.user_id = any (people) and not exists (select 1 from guardian_students where guardian_id = g.id);
  perform forget_logins(people);
end $$;

-- What they did for the school stays: attendance they took, receipts they wrote, and salaries paid to them, as ordinary expenses.
create function delete_staff(member uuid) returns void language plpgsql security definer set search_path = public as $$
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
  perform forget_logins(array[person]);
end $$;

-- A message leaves the diary and the alerts. The audit log keeps what it said.
create function delete_message(message bigint) returns void language sql security definer set search_path = public as $$
  delete from notifications where school_id = current_school() and type = 'diary' and ref = message::text;
  delete from diary_messages where school_id = current_school() and id = message;
$$;

revoke all on function member_schools, delete_where, forget_logins, delete_school, delete_student, delete_staff, delete_message from public;
grant execute on function member_schools, delete_school, delete_student, delete_staff, delete_message to school_app;
