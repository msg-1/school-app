-- Other names a class goes by, so that a school from any board recognises it.
alter table standards add other_names text not null default '';
update standards s set other_names = x.other from (values
  ('Nursery', 'Pre-Nursery, Balvatika 1'), ('LKG', 'PP1, Lower Kindergarten, Balvatika 2'), ('UKG', 'PP2, Upper Kindergarten, Balvatika 3'),
  ('Class 1', 'Grade 1, 1st Standard'), ('Class 2', 'Grade 2, 2nd Standard'), ('Class 3', 'Grade 3, 3rd Standard'), ('Class 4', 'Grade 4, 4th Standard'),
  ('Class 5', 'Grade 5, 5th Standard'), ('Class 6', 'Grade 6, 6th Standard'), ('Class 7', 'Grade 7, 7th Standard'), ('Class 8', 'Grade 8, 8th Standard'),
  ('Class 9', 'Grade 9, 9th Standard'), ('Class 10', 'Grade 10, 10th Standard'), ('Class 11', 'Grade 11, 11th Standard'), ('Class 12', 'Grade 12, 12th Standard')) as x (name, other)
where s.name = x.name;

-- A student may get off at another stop than the one they get on at. Empty means the same stop.
alter table riders add drop_stop_id uuid,
  add foreign key (school_id, drop_stop_id) references stops (school_id, id),
  add check (drop_stop_id is null or (mode = 'both' and drop_stop_id <> stop_id));
create index on riders (drop_stop_id);
/* Each way a student rides, with the stop for that way. */
create view rides with (security_invoker = true) as
  select id, school_id, student_id, 'morning' as direction, stop_id, from_date, to_date from riders where mode <> 'drop'
  union all select id, school_id, student_id, 'evening', coalesce(drop_stop_id, stop_id), from_date, to_date from riders where mode <> 'pickup';
grant select on rides to school_app;

-- A change for one day can be for the morning or the evening alone. A whole day is two rows.
alter table route_days add direction text not null default 'morning' check (direction in ('morning', 'evening'));
alter table route_days alter direction drop default;
alter table route_days drop constraint route_days_pkey;
insert into route_days (school_id, route_id, date, vehicle_id, driver_id, attendant_id, delay_minutes, is_cancelled, note, direction)
  select school_id, route_id, date, vehicle_id, driver_id, attendant_id, delay_minutes, is_cancelled, note, 'evening' from route_days;
alter table route_days add primary key (route_id, date, direction);

-- The papers a school bus must carry. Empty means not entered.
alter table vehicles add insurance_until date, add fitness_until date, add pollution_until date;
