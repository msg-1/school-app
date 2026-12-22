-- What one person may do beside, or in place of, their role: for a time, or until the head stops it.
-- A full row gives the head's access. The other row sets single areas, such as {"fees": "view"}. Each person has at most one of each.
create table staff_access (
  school_id uuid not null,
  staff_id uuid not null,
  is_full boolean not null,
  areas jsonb not null default '{}',
  starts_at timestamptz not null default now(),
  ends_at timestamptz check (ends_at > starts_at),
  given_by uuid not null references users,
  primary key (staff_id, is_full),
  foreign key (school_id, staff_id) references staff (school_id, id) on delete cascade
);
create index on staff_access (school_id);
alter table staff_access enable row level security;
create policy one_school on staff_access using (school_id = current_school()) with check (school_id = current_school());
grant select, insert, update, delete on staff_access to school_app;

-- The head, and whoever has the head's access now. Alerts for the head go to all of them.
create view acting_heads with (security_invoker = true) as
  select s.id as staff_id, s.user_id from staff s where s.is_active and (
    exists (select 1 from staff_roles r where r.staff_id = s.id and r.role = 'admin')
    or exists (select 1 from staff_access a where a.staff_id = s.id and a.is_full and a.starts_at <= now() and coalesce(a.ends_at, 'infinity') > now()));
grant select on acting_heads to school_app;

drop function session_context(text);
create function session_context(hash text) returns table (
    user_id uuid, must_change_password boolean, is_platform_owner boolean,
    school_id uuid, staff_id uuid, guardian_id uuid, student_id uuid, roles text[], stands_in boolean, overrides jsonb, personal jsonb, modules jsonb)
  language sql stable security definer set search_path = public
  as $$
    select u.id, u.must_change_password, u.is_platform_owner, coalesce(t.school_id, g.school_id, c.school_id, case when u.is_platform_owner then k.id end), t.id, g.id, c.id,
      case when u.is_platform_owner and k.id is not null then array['admin'] when f.staff_id is not null and not 'admin' = any (x.roles) then x.roles || 'admin'::text else x.roles end,
      not u.is_platform_owner and f.staff_id is not null and not 'admin' = any (x.roles),
      coalesce((select jsonb_agg(jsonb_build_object('role', p.role, 'area', p.area, 'access', p.access))
                from role_permissions p where p.school_id = t.school_id), '[]'),
      coalesce((select a.areas from staff_access a where a.staff_id = t.id and not a.is_full and a.starts_at <= now() and coalesce(a.ends_at, 'infinity') > now()), '{}'),
      (select v.value from settings v where v.school_id = k.id and v.key = 'modules'
         and v.effective_from <= (now() at time zone 'Asia/Kolkata')::date order by v.effective_from desc, v.id desc limit 1)
    from sessions s join users u on u.id = s.user_id
    left join schools k on k.id = s.active_school_id and (k.is_on or u.is_platform_owner)
    left join staff t on t.user_id = u.id and t.school_id = k.id and t.is_active
    left join staff_access f on f.staff_id = t.id and f.is_full and f.starts_at <= now() and coalesce(f.ends_at, 'infinity') > now()
    cross join lateral (select coalesce((select array_agg(r.role) from staff_roles r where r.staff_id = t.id), '{}') as roles) x
    left join guardians g on g.user_id = u.id and g.school_id = k.id and exists (
      select 1 from guardian_students l join students y on y.id = l.student_id where l.guardian_id = g.id and y.exited_on is null)
    left join students c on c.user_id = u.id and c.school_id = k.id and c.login_on and c.exited_on is null
    where s.token_hash = hash and s.expires_at > now()
  $$;
revoke all on function session_context from public;
grant execute on function session_context to school_app;
