-- Stage 2: login, schools, staff, classes, settings, audit.
-- Run as the database owner. The app itself connects as school_app, which cannot bypass row security.

create table schools (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  registration_no text not null default '',
  phone text not null default '',
  email text not null default '',
  address text not null default '',
  pack text not null check (pack in ('small', 'medium', 'large')),
  created_at timestamptz not null default now()
);

-- A login belongs to a person, not a school, so there is no school_id here.
create table users (
  id uuid primary key default gen_random_uuid(),
  email text unique check (email = lower(email)),
  phone text unique,
  password_hash text not null,
  must_change_password boolean not null default true,
  is_platform_owner boolean not null default false,
  created_at timestamptz not null default now(),
  check (email is not null or phone is not null)
);

create table sessions (
  token_hash text primary key,
  user_id uuid not null references users on delete cascade,
  active_school_id uuid references schools on delete cascade,
  expires_at timestamptz not null
);
create index on sessions (user_id);

create table login_attempts (
  identifier text primary key,
  failures int not null,
  locked_until timestamptz,
  last_at timestamptz not null default now()
);

create table staff (
  id uuid not null default gen_random_uuid(),
  school_id uuid not null references schools,
  user_id uuid not null references users,
  first_name text not null,
  last_name text not null default '',
  qualification text not null default '',
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  primary key (id),
  unique (school_id, id),
  constraint staff_one_per_school unique (school_id, user_id)
);
create index on staff (user_id);

create table staff_roles (
  school_id uuid not null,
  staff_id uuid not null,
  role text not null check (role in ('admin', 'teacher', 'accountant', 'transport_manager', 'driver', 'attendant')),
  primary key (staff_id, role),
  foreign key (school_id, staff_id) references staff (school_id, id) on delete cascade
);

create table role_permissions (
  school_id uuid not null references schools,
  role text not null check (role <> 'admin'),
  area text not null,
  access text not null check (access in ('none', 'own', 'view', 'edit')),
  primary key (school_id, role, area)
);

create table academic_years (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references schools,
  name text not null,
  starts_on date not null,
  ends_on date not null check (ends_on > starts_on),
  status text not null check (status in ('future', 'current', 'passed')),
  unique (school_id, id),
  constraint academic_years_name unique (school_id, name)
);
create unique index one_current_year on academic_years (school_id) where status = 'current';

create table courses (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references schools,
  name text not null,
  position int not null default 0,
  unique (school_id, id),
  constraint courses_name unique (school_id, name)
);

-- "standard" is the class or grade, such as Class 5. "class" is a reserved word in code.
create table standards (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null,
  course_id uuid not null,
  name text not null,
  position int not null default 0,
  unique (school_id, id),
  constraint standards_name unique (course_id, name),
  -- Foreign keys skip row security, so every one carries school_id to stop links across schools.
  foreign key (school_id, course_id) references courses (school_id, id)
);

create table subjects (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null,
  standard_id uuid not null,
  name text not null,
  is_elective boolean not null default false,
  position int not null default 0,
  unique (school_id, id),
  constraint subjects_name unique (standard_id, name),
  foreign key (school_id, standard_id) references standards (school_id, id) on delete cascade
);

create table batches (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null,
  standard_id uuid not null,
  year_id uuid not null,
  name text not null,
  class_teacher_id uuid,
  unique (school_id, id),
  constraint batches_name unique (year_id, standard_id, name),
  foreign key (school_id, standard_id) references standards (school_id, id),
  foreign key (school_id, year_id) references academic_years (school_id, id),
  foreign key (school_id, class_teacher_id) references staff (school_id, id)
);

create table batch_subjects (
  school_id uuid not null,
  batch_id uuid not null,
  subject_id uuid not null,
  teacher_id uuid,
  primary key (batch_id, subject_id),
  foreign key (school_id, batch_id) references batches (school_id, id) on delete cascade,
  foreign key (school_id, subject_id) references subjects (school_id, id) on delete cascade,
  foreign key (school_id, teacher_id) references staff (school_id, id)
);

create table holidays (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references schools,
  from_date date not null,
  to_date date not null check (to_date >= from_date),
  reason text not null,
  added_by uuid not null references users
);

-- Append-only: a change is a new row, so past values stay readable and any change can be undone.
create table settings (
  id bigint generated always as identity primary key,
  school_id uuid not null references schools,
  key text not null,
  value jsonb not null,
  effective_from date not null,
  changed_by uuid not null references users,
  created_at timestamptz not null default now()
);
create index on settings (school_id, key, effective_from desc, id desc);

create table audit_log (
  id bigint generated always as identity primary key,
  school_id uuid not null references schools,
  user_id uuid not null references users,
  request_id text not null,
  action text not null,
  entity text not null,
  entity_id text not null,
  before jsonb,
  after jsonb,
  created_at timestamptz not null default now()
);
create index on audit_log (school_id, id desc);

-- Row security: each transaction names its school, and only that school's rows exist for it.
create function current_school() returns uuid language sql stable
  as $$ select nullif(current_setting('app.school_id', true), '')::uuid $$;

do $$
declare t text;
begin
  foreach t in array array['staff', 'staff_roles', 'role_permissions', 'academic_years', 'courses', 'standards',
    'subjects', 'batches', 'batch_subjects', 'holidays', 'settings', 'audit_log'] loop
    execute format('alter table %I enable row level security', t);
    execute format('create policy one_school on %I using (school_id = current_school()) with check (school_id = current_school())', t);
  end loop;
end $$;

alter table schools enable row level security;
create policy own_school on schools using (id = current_school()) with check (id = current_school());
create policy platform_reads on schools for select using (current_setting('app.platform', true) = 'on');

-- The three lookups below must cross schools, so they run as the owner and return only what login needs.
create function user_schools(uid uuid) returns table (id uuid, name text)
  language sql stable security definer set search_path = public
  as $$ select s.id, s.name from staff t join schools s on s.id = t.school_id
        where t.user_id = uid and t.is_active order by s.name $$;

create function user_is_shared(uid uuid, sid uuid) returns boolean
  language sql stable security definer set search_path = public
  as $$ select exists (select 1 from users where id = uid and is_platform_owner)
            or exists (select 1 from staff where user_id = uid and school_id <> sid) $$;

create function session_context(hash text) returns table (
    user_id uuid, must_change_password boolean, is_platform_owner boolean,
    school_id uuid, staff_id uuid, roles text[], overrides jsonb)
  language sql stable security definer set search_path = public
  as $$
    select u.id, u.must_change_password, u.is_platform_owner, t.school_id, t.id,
      coalesce((select array_agg(r.role) from staff_roles r where r.staff_id = t.id), '{}'),
      coalesce((select jsonb_agg(jsonb_build_object('role', p.role, 'area', p.area, 'access', p.access))
                from role_permissions p where p.school_id = t.school_id), '[]')
    from sessions s join users u on u.id = s.user_id
    left join staff t on t.user_id = u.id and t.school_id = s.active_school_id and t.is_active
    where s.token_hash = hash and s.expires_at > now()
  $$;

grant usage on schema public to school_app;
grant select, insert, update, delete on all tables in schema public to school_app;
revoke update, delete on audit_log, settings from school_app;
revoke delete on schools, users, staff from school_app;
revoke all on function user_schools, user_is_shared, session_context from public;
grant execute on function user_schools, user_is_shared, session_context to school_app;
