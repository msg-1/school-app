-- Stage 3: students, parents, attendance, timetable, diary, alerts.

create table students (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references schools,
  first_name text not null,
  last_name text not null default '',
  phone text,
  email text not null default '',
  address text not null default '',
  admission_no text not null,
  joined_on date not null,
  exited_on date check (exited_on >= joined_on),
  exit_reason text not null default '',
  tc_no text not null default '',
  -- Optional admission fields, listed in students/fields.ts, plus the school's own fields.
  details jsonb not null default '{}',
  created_at timestamptz not null default now(),
  unique (school_id, id),
  constraint students_admission_no unique (school_id, admission_no)
);

create table guardians (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references schools,
  user_id uuid not null references users,
  unique (school_id, id),
  unique (school_id, user_id)
);
create index on guardians (user_id);

create table guardian_students (
  school_id uuid not null,
  guardian_id uuid not null,
  student_id uuid not null,
  primary key (guardian_id, student_id),
  foreign key (school_id, guardian_id) references guardians (school_id, id),
  foreign key (school_id, student_id) references students (school_id, id)
);
create index on guardian_students (student_id);

-- Both dates are included. An open enrolment has no last day.
create table enrolments (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null,
  student_id uuid not null,
  batch_id uuid not null,
  from_date date not null,
  to_date date check (to_date >= from_date),
  unique (school_id, id),
  foreign key (school_id, student_id) references students (school_id, id),
  foreign key (school_id, batch_id) references batches (school_id, id)
);
create unique index one_open_enrolment on enrolments (student_id) where to_date is null;
create index on enrolments (batch_id);

create table student_electives (
  school_id uuid not null,
  enrolment_id uuid not null,
  subject_id uuid not null,
  primary key (enrolment_id, subject_id),
  foreign key (school_id, enrolment_id) references enrolments (school_id, id) on delete cascade,
  foreign key (school_id, subject_id) references subjects (school_id, id) on delete cascade
);

create table profile_updates (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null,
  student_id uuid not null,
  changes jsonb not null,
  status text not null default 'pending' check (status in ('pending', 'accepted', 'rejected')),
  submitted_by uuid references users,
  submitted_at timestamptz not null default now(),
  reviewed_by uuid references users,
  foreign key (school_id, student_id) references students (school_id, id)
);
create unique index one_pending_update on profile_updates (student_id) where status = 'pending';

create table update_links (
  token_hash text primary key,
  school_id uuid not null,
  student_id uuid not null,
  expires_at timestamptz not null,
  foreign key (school_id, student_id) references students (school_id, id)
);

create table attendance_sessions (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null,
  batch_id uuid not null,
  date date not null,
  number int not null,
  taken_by uuid not null references users,
  is_cover boolean not null,
  saved_at timestamptz not null default now(),
  unique (school_id, id),
  unique (batch_id, date, number),
  foreign key (school_id, batch_id) references batches (school_id, id)
);

create table attendance_marks (
  school_id uuid not null,
  session_id uuid not null,
  student_id uuid not null,
  is_present boolean not null,
  primary key (session_id, student_id),
  foreign key (school_id, session_id) references attendance_sessions (school_id, id) on delete cascade,
  foreign key (school_id, student_id) references students (school_id, id)
);
create index on attendance_marks (student_id);

create table leave_notices (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null,
  student_id uuid not null,
  from_date date not null,
  to_date date not null check (to_date >= from_date),
  reason text not null,
  cancelled boolean not null default false,
  sent_by uuid not null references users,
  created_at timestamptz not null default now(),
  foreign key (school_id, student_id) references students (school_id, id)
);
create index on leave_notices (student_id);

create table staff_attendance (
  school_id uuid not null,
  staff_id uuid not null,
  date date not null,
  status text not null check (status in ('present', 'half', 'absent', 'leave')),
  remarks text not null default '',
  primary key (staff_id, date),
  foreign key (school_id, staff_id) references staff (school_id, id)
);

create table periods (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references schools,
  name text not null,
  starts_at time not null,
  ends_at time not null check (ends_at > starts_at),
  is_break boolean not null default false,
  unique (school_id, id)
);

-- The teacher is not stored here: it comes from batch_subjects, so changing it there updates every period.
create table timetable_slots (
  school_id uuid not null,
  batch_id uuid not null,
  weekday int not null check (weekday between 0 and 6),
  period_id uuid not null,
  subject_id uuid not null,
  primary key (batch_id, weekday, period_id),
  foreign key (school_id, batch_id) references batches (school_id, id) on delete cascade,
  foreign key (school_id, period_id) references periods (school_id, id) on delete cascade,
  foreign key (batch_id, subject_id) references batch_subjects (batch_id, subject_id) on delete cascade
);

-- No batch and no student means the whole school.
create table diary_messages (
  id bigint generated always as identity primary key,
  school_id uuid not null references schools,
  batch_id uuid,
  student_id uuid,
  sender_id uuid not null references users,
  from_parent boolean not null default false,
  body text not null,
  created_at timestamptz not null default now(),
  check (batch_id is null or student_id is null),
  check (not from_parent or student_id is not null),
  foreign key (school_id, batch_id) references batches (school_id, id),
  foreign key (school_id, student_id) references students (school_id, id)
);
create index on diary_messages (student_id, id desc);
create index on diary_messages (batch_id, id desc);

-- ref stops the same alert being sent twice, such as when a register is saved again.
create table notifications (
  id bigint generated always as identity primary key,
  school_id uuid not null references schools,
  user_id uuid not null references users,
  type text not null,
  ref text not null,
  body text not null,
  link text not null,
  read_at timestamptz,
  created_at timestamptz not null default now(),
  unique (user_id, type, ref)
);
create index on notifications (school_id, user_id, id desc);

do $$
declare t text;
begin
  foreach t in array array['students', 'guardians', 'guardian_students', 'enrolments', 'student_electives', 'profile_updates',
    'update_links', 'attendance_sessions', 'attendance_marks', 'leave_notices', 'staff_attendance', 'periods',
    'timetable_slots', 'diary_messages', 'notifications'] loop
    execute format('alter table %I enable row level security', t);
    execute format('create policy one_school on %I using (school_id = current_school()) with check (school_id = current_school())', t);
    execute format('grant select, insert, update, delete on %I to school_app', t);
  end loop;
end $$;
revoke delete on students, guardians, profile_updates, leave_notices from school_app;
revoke update, delete on diary_messages from school_app;

-- A parent belongs to a school while they have a child studying there.
create or replace function user_schools(uid uuid) returns table (id uuid, name text)
  language sql stable security definer set search_path = public
  as $$ select s.id, s.name from schools s where
          exists (select 1 from staff t where t.school_id = s.id and t.user_id = uid and t.is_active)
          or exists (select 1 from guardians g join guardian_students l on l.guardian_id = g.id join students c on c.id = l.student_id
                     where g.school_id = s.id and g.user_id = uid and c.exited_on is null)
        order by s.name $$;

create or replace function user_is_shared(uid uuid, sid uuid) returns boolean
  language sql stable security definer set search_path = public
  as $$ select exists (select 1 from users where id = uid and is_platform_owner)
            or exists (select 1 from staff where user_id = uid and school_id <> sid)
            or exists (select 1 from guardians where user_id = uid and school_id <> sid) $$;

drop function session_context(text);
create function session_context(hash text) returns table (
    user_id uuid, must_change_password boolean, is_platform_owner boolean,
    school_id uuid, staff_id uuid, guardian_id uuid, roles text[], overrides jsonb, modules jsonb)
  language sql stable security definer set search_path = public
  as $$
    select u.id, u.must_change_password, u.is_platform_owner, coalesce(t.school_id, g.school_id), t.id, g.id,
      coalesce((select array_agg(r.role) from staff_roles r where r.staff_id = t.id), '{}'),
      coalesce((select jsonb_agg(jsonb_build_object('role', p.role, 'area', p.area, 'access', p.access))
                from role_permissions p where p.school_id = t.school_id), '[]'),
      (select v.value from settings v where v.school_id = s.active_school_id and v.key = 'modules'
         and v.effective_from <= (now() at time zone 'Asia/Kolkata')::date order by v.effective_from desc, v.id desc limit 1)
    from sessions s join users u on u.id = s.user_id
    left join staff t on t.user_id = u.id and t.school_id = s.active_school_id and t.is_active
    left join guardians g on g.user_id = u.id and g.school_id = s.active_school_id and exists (
      select 1 from guardian_students l join students c on c.id = l.student_id where l.guardian_id = g.id and c.exited_on is null)
    where s.token_hash = hash and s.expires_at > now()
  $$;

-- Finds the student a parent's link is for, before any school is known.
create function update_link_target(hash text) returns table (school_id uuid, student_id uuid)
  language sql stable security definer set search_path = public
  as $$ select l.school_id, l.student_id from update_links l where l.token_hash = hash and l.expires_at > now() $$;

revoke all on function session_context, update_link_target from public;
grant execute on function session_context, update_link_target to school_app;
