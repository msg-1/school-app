-- Students can log in too, with a name made from the school's short code and their admission number, such as YSN-ADM-0001.
alter table users add username text unique check (username = lower(username));
alter table users drop constraint users_check;
alter table users add constraint users_has_a_name check (email is not null or phone is not null or username is not null);

-- The short code: the first letters of the school's name, with a number when another school has the same.
-- It is fixed when the school is added, so that login names keep working when the school changes its name.
alter table schools add code text unique check (code ~ '^[a-z]+[0-9]*$');
create function set_school_code() returns trigger language plpgsql security definer set search_path = public as $$
declare
  letters text;
  n int := 1;
begin
  select lower(left(string_agg(left(w, 1), '' order by i), 4)) into letters
    from regexp_split_to_table(regexp_replace(new.name, '[^A-Za-z ]', '', 'g'), ' +') with ordinality as x (w, i) where w <> '';
  if length(letters) < 2 then letters := lower(left(regexp_replace(new.name, '[^A-Za-z]', '', 'g'), 3)); end if;
  if coalesce(letters, '') = '' then letters := 'sch'; end if;
  new.code := letters;
  while exists (select 1 from schools where code = new.code) loop n := n + 1; new.code := letters || n; end loop;
  return new;
end $$;
create trigger school_code before insert on schools for each row execute function set_school_code();
do $$
declare
  s record;
begin
  -- One at a time, so that each sees the codes given before it. The trigger's own rule is used.
  create trigger old_school_code before update on schools for each row execute function set_school_code();
  for s in select id from schools order by created_at loop update schools set name = name where id = s.id; end loop;
  drop trigger old_school_code on schools;
end $$;
alter table schools alter code set not null;

-- One login for each student. The office can turn it off, and what they wrote stays.
alter table students add user_id uuid unique references users, add login_on boolean not null default false;

-- A note about one student goes to the parent alone, unless the school also shows it to the student.
alter table diary_messages add from_student boolean not null default false, add for_student boolean not null default false;
alter table diary_messages add constraint student_messages check (
  (not for_student or student_id is not null) and (not from_student or (for_student and not from_parent)));

create or replace function user_schools(uid uuid) returns table (id uuid, name text)
  language sql stable security definer set search_path = public
  as $$ select s.id, s.name from schools s where
          exists (select 1 from staff t where t.school_id = s.id and t.user_id = uid and t.is_active)
          or exists (select 1 from guardians g join guardian_students l on l.guardian_id = g.id join students c on c.id = l.student_id
                     where g.school_id = s.id and g.user_id = uid and c.exited_on is null)
          or exists (select 1 from students c where c.school_id = s.id and c.user_id = uid and c.login_on and c.exited_on is null)
        order by s.name $$;

drop function session_context(text);
create function session_context(hash text) returns table (
    user_id uuid, must_change_password boolean, is_platform_owner boolean,
    school_id uuid, staff_id uuid, guardian_id uuid, student_id uuid, roles text[], overrides jsonb, modules jsonb)
  language sql stable security definer set search_path = public
  as $$
    select u.id, u.must_change_password, u.is_platform_owner, coalesce(t.school_id, g.school_id, c.school_id), t.id, g.id, c.id,
      coalesce((select array_agg(r.role) from staff_roles r where r.staff_id = t.id), '{}'),
      coalesce((select jsonb_agg(jsonb_build_object('role', p.role, 'area', p.area, 'access', p.access))
                from role_permissions p where p.school_id = t.school_id), '[]'),
      (select v.value from settings v where v.school_id = s.active_school_id and v.key = 'modules'
         and v.effective_from <= (now() at time zone 'Asia/Kolkata')::date order by v.effective_from desc, v.id desc limit 1)
    from sessions s join users u on u.id = s.user_id
    left join staff t on t.user_id = u.id and t.school_id = s.active_school_id and t.is_active
    left join guardians g on g.user_id = u.id and g.school_id = s.active_school_id and exists (
      select 1 from guardian_students l join students k on k.id = l.student_id where l.guardian_id = g.id and k.exited_on is null)
    left join students c on c.user_id = u.id and c.school_id = s.active_school_id and c.login_on and c.exited_on is null
    where s.token_hash = hash and s.expires_at > now()
  $$;
revoke all on function session_context, set_school_code from public;
grant execute on function session_context to school_app;
