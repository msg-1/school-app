-- The parts of the app that the platform owner gives to a school. The head can hide some of them, but cannot add others.
alter table schools add features text[];
-- A school that is already here keeps every part it was given at the start or has turned on since.
update schools s set features = coalesce(
  (select array_agg(distinct m) from settings v, jsonb_array_elements_text(v.value) m where v.school_id = s.id and v.key = 'modules'),
  '{attendance,timetable,diary,fees,tests,exams,transport}');
alter table schools alter features set not null;

-- As in 013, but `modules` holds only what the school was given and has not hidden.
create or replace function session_context(hash text) returns table (
    user_id uuid, must_change_password boolean, is_platform_owner boolean,
    school_id uuid, staff_id uuid, guardian_id uuid, student_id uuid, roles text[], stands_in boolean, overrides jsonb, personal jsonb, modules jsonb)
  language sql stable security definer set search_path = public, pg_temp
  as $$
    select u.id, u.must_change_password, u.is_platform_owner, coalesce(t.school_id, g.school_id, c.school_id, case when u.is_platform_owner then k.id end), t.id, g.id, c.id,
      case when u.is_platform_owner and k.id is not null then array['admin'] when f.staff_id is not null and not 'admin' = any (x.roles) then x.roles || 'admin'::text else x.roles end,
      not u.is_platform_owner and f.staff_id is not null and not 'admin' = any (x.roles),
      coalesce((select jsonb_agg(jsonb_build_object('role', p.role, 'area', p.area, 'access', p.access))
                from role_permissions p where p.school_id = t.school_id), '[]'),
      coalesce((select a.areas from staff_access a where a.staff_id = t.id and not a.is_full and a.starts_at <= now() and coalesce(a.ends_at, 'infinity') > now()), '{}'),
      case when k.id is not null then (select coalesce(jsonb_agg(m), '[]') from unnest(k.features) m where w.value is null or w.value ? m) end
    from sessions s join users u on u.id = s.user_id
    left join schools k on k.id = s.active_school_id and (k.is_on or u.is_platform_owner)
    left join lateral (select v.value from settings v where v.school_id = k.id and v.key = 'modules'
      and v.effective_from <= (now() at time zone 'Asia/Kolkata')::date order by v.effective_from desc, v.id desc limit 1) w on true
    left join staff t on t.user_id = u.id and t.school_id = k.id and t.is_active
    left join staff_access f on f.staff_id = t.id and f.is_full and f.starts_at <= now() and coalesce(f.ends_at, 'infinity') > now()
    cross join lateral (select coalesce((select array_agg(r.role) from staff_roles r where r.staff_id = t.id), '{}') as roles) x
    left join guardians g on g.user_id = u.id and g.school_id = k.id and exists (
      select 1 from guardian_students l join students y on y.id = l.student_id where l.guardian_id = g.id and y.exited_on is null)
    left join students c on c.user_id = u.id and c.school_id = k.id and c.login_on and c.exited_on is null
    where s.token_hash = hash and s.expires_at > now()
  $$;
