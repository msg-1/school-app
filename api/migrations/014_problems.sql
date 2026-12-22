-- Failures that the app noticed by itself, and problems that staff wrote about. Only the platform owner reads them.
create table problems (
  id uuid primary key default gen_random_uuid(),
  -- server: a request failed. screen: a page stopped working. report: a person wrote it.
  kind text not null check (kind in ('server', 'screen', 'report')),
  place text not null,
  what text not null,
  detail text not null default '',
  -- Only a report belongs to a school, and goes with it. A failure is shared by everyone who met it.
  school_id uuid references schools,
  times int not null default 1,
  first_at timestamptz not null default now(),
  last_at timestamptz not null default now(),
  request_id text not null,
  fixed_by uuid references users,
  fixed_at timestamptz,
  answer text not null default ''
);
-- The same failure is one row until it is fixed. If it comes back later, it is a new one.
create unique index problems_open on problems (kind, place, md5(what)) where fixed_at is null and kind <> 'report';
create index on problems (fixed_at, last_at);
create table problem_people (
  problem_id uuid not null references problems on delete cascade,
  user_id uuid not null references users,
  school_id uuid references schools,
  last_at timestamptz not null default now(),
  primary key (problem_id, user_id)
);
create index on problem_people (user_id, last_at);

alter table problems enable row level security;
alter table problem_people enable row level security;
create policy owner_reads on problems for select using (current_setting('app.platform', true) = 'on');
create policy owner_fixes on problems for update using (current_setting('app.platform', true) = 'on');
create policy owner_reads on problem_people for select using (current_setting('app.platform', true) = 'on');
grant select, update (fixed_by, fixed_at, answer) on problems to school_app;
grant select on problem_people to school_app;

-- The only way in. False when one person has sent too many today; failures of the server itself always count.
create function note_problem(p_kind text, p_place text, p_what text, p_detail text, p_request text, p_school uuid, p_user uuid) returns boolean
  language plpgsql security definer set search_path = public as $$
declare
  found_id uuid;
begin
  if p_kind <> 'server' and (select count(*) from problem_people where user_id = p_user and last_at > now() - interval '1 day') >= 30 then return false; end if;
  insert into problems (kind, place, what, detail, request_id, school_id) values (p_kind, p_place, p_what, p_detail, p_request, case when p_kind = 'report' then p_school end)
    on conflict (kind, place, md5(what)) where fixed_at is null and kind <> 'report'
    do update set times = problems.times + 1, last_at = now(), request_id = excluded.request_id, detail = excluded.detail
    returning id into found_id;
  if p_user is not null then
    insert into problem_people (problem_id, user_id, school_id) values (found_id, p_user, p_school)
      on conflict (problem_id, user_id) do update set last_at = now(), school_id = excluded.school_id;
  end if;
  return true;
end $$;
revoke all on function note_problem from public;
grant execute on function note_problem to school_app;
