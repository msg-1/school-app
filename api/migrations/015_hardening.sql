-- A second wall, for the case that someone ever manages to run SQL as the app.
-- Functions that run with the owner's rights must not look at temporary tables first, because the app's login could make some.
do $$ declare f regprocedure; begin
  for f in select oid::regprocedure from pg_proc where prosecdef and pronamespace = 'public'::regnamespace loop
    execute format('alter function %s set search_path = public, pg_temp', f);
  end loop;
  execute format('revoke temporary on database %I from public', current_database());
end $$;

-- The app never makes a platform owner. That is done with the owner's connection, by create-owner.
do $$ declare cols text; begin
  select string_agg(quote_ident(column_name), ', ') into cols from information_schema.columns
    where table_schema = 'public' and table_name = 'users' and column_name <> 'is_platform_owner';
  revoke insert, update on users from school_app;
  execute format('grant insert (%s), update (%s) on users to school_app', cols, cols);
end $$;
revoke insert, update, delete on migrations from school_app;

create or replace function delete_school(sid uuid, by_user uuid) returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare
  people uuid[];
begin
  if not exists (select 1 from schools where id = sid and not is_on for update) then raise exception 'only a paused school can be deleted'; end if;
  if sid is distinct from current_school() or not exists (select 1 from users where id = by_user and is_platform_owner) then raise exception 'only the platform owner can delete a school, from inside it'; end if;
  select array_agg(user_id) into people from (
    select user_id from staff where school_id = sid union select user_id from guardians where school_id = sid union select user_id from students where school_id = sid and user_id is not null) x;
  insert into deleted_schools (id, name, deleted_by) select id, name, by_user from schools where id = sid;
  update sessions set active_school_id = null where active_school_id = sid;
  perform delete_where('school_id', sid);
  delete from schools where id = sid;
  perform forget_logins(people);
end $$;

-- A change planned for a later day can be taken back until that day. What has already applied stays in the history for good.
grant delete on settings to school_app;
create policy only_plans on settings as restrictive for delete using (effective_from > (now() at time zone 'Asia/Kolkata')::date);

-- The last receipt number of each school. Counting the receipts instead would give a number twice after a student was deleted.
create table receipt_numbers (
  school_id uuid primary key references schools,
  last int not null
);
insert into receipt_numbers select school_id, max(seq) from payments group by 1;
alter table receipt_numbers enable row level security;
create policy one_school on receipt_numbers using (school_id = current_school()) with check (school_id = current_school());
grant select, insert, update on receipt_numbers to school_app;

-- Whether someone who joined late pays for the whole year, as the school's setting was on that day. Filled in when their fees are first worked out.
alter table enrolments add whole_year boolean;

-- Finding where one student sits today.
create index on enrolments (student_id);
