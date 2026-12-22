-- What visitors of the public website send: messages, and bookings of a live demo. It belongs to no school.
create table enquiries (
  id uuid primary key,
  kind text not null check (kind in ('message', 'demo')),
  name text not null,
  phone text not null,
  email text,
  school text not null default '',
  city text not null default '',
  topic text not null default '',
  message text not null default '',
  demo_on date,
  demo_at time,
  status text not null default 'new' check (status in ('new', 'done', 'cancelled')),
  handled_by uuid references users (id),
  handled_at timestamptz,
  created_at timestamptz not null default now(),
  check ((kind = 'demo') = (demo_on is not null and demo_at is not null))
);
-- One demo at a time. A cancelled one frees its time.
create unique index enquiries_demo_time on enquiries (demo_on, demo_at) where status <> 'cancelled';
create index on enquiries (phone, created_at);

-- Anyone may send one. Only the platform owner may read, change or delete them.
alter table enquiries enable row level security;
create policy anyone_sends on enquiries for insert with check (status = 'new' and handled_by is null);
create policy owner_reads on enquiries for select using (current_setting('app.platform', true) = 'on');
create policy owner_changes on enquiries for update using (current_setting('app.platform', true) = 'on');
create policy owner_deletes on enquiries for delete using (current_setting('app.platform', true) = 'on');
grant select, insert, delete on enquiries to school_app;
grant update (status, handled_by, handled_at) on enquiries to school_app;

-- The website needs to know which times are taken, and how much one phone number sent today, but nothing about who.
create function taken_demo_times() returns table (demo_on date, demo_at time)
  language sql stable security definer set search_path = public
  as $$ select demo_on, demo_at from enquiries where kind = 'demo' and status <> 'cancelled' and demo_on >= (now() at time zone 'Asia/Kolkata')::date $$;
create function enquiries_today(p text) returns table (mine bigint, everyone bigint)
  language sql stable security definer set search_path = public
  as $$ select count(*) filter (where phone = p), count(*) from enquiries where created_at > now() - interval '1 day' $$;
revoke all on function taken_demo_times, enquiries_today from public;
grant execute on function taken_demo_times, enquiries_today to school_app;
