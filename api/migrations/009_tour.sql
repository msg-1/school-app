-- The tour of the app opens by itself once for each person, on whichever device they log in first.
alter table users add tour_seen boolean not null default false;
