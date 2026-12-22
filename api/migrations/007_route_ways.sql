-- A route runs both ways, or only in the morning or the evening.
alter table routes add runs text not null default 'both' check (runs in ('both', 'morning', 'evening'));
-- How near the bus must come to this stop, in metres. Empty means the school's own setting.
alter table stops add radius_m int check (radius_m between 30 and 1000);
