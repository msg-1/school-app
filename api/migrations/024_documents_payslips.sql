-- Documents that the school sends with a diary message, and the parts of a salary for the payslip.

alter table expenses add salary_parts jsonb;

alter table diary_messages add unique (school_id, id);
-- Kept in the database, so that the nightly copy, row security and deleting cover them. A document goes with its message.
create table diary_files (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references schools,
  message_id bigint,
  name text not null,
  type text not null,
  size int not null check (size between 1 and 5242880),
  data bytea not null,
  added_by uuid not null references users,
  created_at timestamptz not null default now(),
  foreign key (school_id, message_id) references diary_messages (school_id, id) on delete cascade
);
create index on diary_files (message_id);
create index on diary_files (school_id);
-- Documents are packed already.
alter table diary_files alter data set storage external;
alter table diary_files enable row level security;
create policy one_school on diary_files using (school_id = current_school()) with check (school_id = current_school());
-- Once sent, a document cannot be changed or removed, like its message.
create policy unsent_change on diary_files as restrictive for update using (message_id is null) with check (true);
create policy unsent_delete on diary_files as restrictive for delete using (message_id is null);
grant select, insert, delete, update (message_id) on diary_files to school_app;
