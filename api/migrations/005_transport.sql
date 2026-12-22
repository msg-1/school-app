-- Stage 6: buses, routes, stops, who rides, day changes and live trips.

create table vehicles (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references schools,
  name text not null,
  plate text not null default '',
  capacity int not null check (capacity between 1 and 200),
  driver_id uuid,
  attendant_id uuid,
  unique (school_id, id),
  constraint vehicles_name unique (school_id, name),
  foreign key (school_id, driver_id) references staff (school_id, id),
  foreign key (school_id, attendant_id) references staff (school_id, id)
);
create table routes (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references schools,
  name text not null,
  vehicle_id uuid,
  -- When the bus usually sets out. Filled in by the first run.
  morning_at time,
  evening_at time,
  unique (school_id, id),
  constraint routes_name unique (school_id, name),
  foreign key (school_id, vehicle_id) references vehicles (school_id, id)
);
-- In morning order. The evening runs the same stops backwards.
create table stops (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null,
  route_id uuid not null,
  position int not null,
  name text not null,
  monthly_paise bigint not null check (monthly_paise >= 0),
  one_way_paise bigint not null check (one_way_paise >= 0),
  lat double precision,
  lng double precision,
  morning_at time,
  evening_at time,
  -- Kept for past riders and trips after it is taken off the route.
  is_removed boolean not null default false,
  check ((lat is null) = (lng is null)),
  unique (school_id, id),
  foreign key (school_id, route_id) references routes (school_id, id)
);
create unique index stops_name on stops (route_id, lower(name)) where not is_removed;
create table riders (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null,
  student_id uuid not null,
  stop_id uuid not null,
  mode text not null check (mode in ('both', 'pickup', 'drop')),
  from_date date not null,
  to_date date check (to_date >= from_date),
  foreign key (school_id, student_id) references students (school_id, id),
  foreign key (school_id, stop_id) references stops (school_id, id)
);
create unique index one_open_ride on riders (student_id) where to_date is null;
create index on riders (stop_id);

-- A change for one day: another bus or crew, a delay, or no bus. It ends by itself because it names its date.
create table route_days (
  school_id uuid not null,
  route_id uuid not null,
  date date not null,
  vehicle_id uuid,
  driver_id uuid,
  attendant_id uuid,
  delay_minutes int not null default 0 check (delay_minutes between 0 and 600),
  is_cancelled boolean not null default false,
  note text not null default '',
  primary key (route_id, date),
  foreign key (school_id, route_id) references routes (school_id, id) on delete cascade,
  foreign key (school_id, vehicle_id) references vehicles (school_id, id) on delete set null (vehicle_id),
  foreign key (school_id, driver_id) references staff (school_id, id),
  foreign key (school_id, attendant_id) references staff (school_id, id)
);

-- Where the bus is now is never saved, only which stops it has reached.
create table trips (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null,
  route_id uuid not null,
  date date not null,
  direction text not null check (direction in ('morning', 'evening')),
  -- The bus and driver of that day, in words, so an old trip still says who drove.
  vehicle text not null,
  driver text not null,
  started_by uuid not null references users,
  started_at timestamptz not null default now(),
  ended_at timestamptz,
  unique (school_id, id),
  unique (route_id, date, direction),
  foreign key (school_id, route_id) references routes (school_id, id)
);
create table trip_stops (
  school_id uuid not null,
  trip_id uuid not null,
  stop_id uuid not null,
  reached_at timestamptz not null default now(),
  how text not null check (how in ('gps', 'hand', 'passed')),
  -- What the stop learned from this visit, so that undoing it forgets it again.
  learned_place boolean not null default false,
  learned_time boolean not null default false,
  primary key (trip_id, stop_id),
  foreign key (school_id, trip_id) references trips (school_id, id) on delete cascade,
  foreign key (school_id, stop_id) references stops (school_id, id)
);
create table trip_missed (
  school_id uuid not null,
  trip_id uuid not null,
  student_id uuid not null,
  primary key (trip_id, student_id),
  foreign key (school_id, trip_id) references trips (school_id, id) on delete cascade,
  foreign key (school_id, student_id) references students (school_id, id)
);

-- A month of bus use is a fee like any other, so it is paid, discounted and reported the same way.
alter table student_fees add bus_month date check (extract(day from bus_month) = 1);
alter table student_fees add constraint student_fees_bus unique (student_id, bus_month);

do $$
declare t text;
begin
  foreach t in array array['vehicles', 'routes', 'stops', 'riders', 'route_days', 'trips', 'trip_stops', 'trip_missed'] loop
    execute format('alter table %I enable row level security', t);
    execute format('create policy one_school on %I using (school_id = current_school()) with check (school_id = current_school())', t);
    execute format('grant select, insert, update, delete on %I to school_app', t);
  end loop;
end $$;
