-- Stage 4: fee structures, what each student owes, payments, expenses and salaries.
-- All money is whole paise.

create table fee_items (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null,
  batch_id uuid not null,
  name text not null,
  -- 'new' is for students admitted for this year. 'chosen' is only for students picked one by one.
  applies text not null check (applies in ('all', 'new', 'chosen')),
  unique (school_id, id),
  constraint fee_items_name unique (batch_id, name),
  foreign key (school_id, batch_id) references batches (school_id, id) on delete cascade
);
create table fee_instalments (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null,
  item_id uuid not null,
  due_on date not null,
  amount_paise bigint not null check (amount_paise > 0),
  unique (school_id, id),
  unique (item_id, due_on),
  foreign key (school_id, item_id) references fee_items (school_id, id) on delete cascade
);
create table fee_item_students (
  school_id uuid not null,
  item_id uuid not null,
  student_id uuid not null,
  primary key (item_id, student_id),
  foreign key (school_id, item_id) references fee_items (school_id, id) on delete cascade,
  foreign key (school_id, student_id) references students (school_id, id)
);

-- What was charged to each student. It keeps its own name and amount, so changing a fee structure never rewrites the past.
create table student_fees (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null,
  student_id uuid not null,
  year_id uuid not null,
  batch_id uuid not null,
  instalment_id uuid,
  late_for uuid unique,
  name text not null,
  due_on date not null,
  amount_paise bigint not null check (amount_paise > 0),
  is_cancelled boolean not null default false,
  created_at timestamptz not null default now(),
  unique (school_id, id),
  -- Lets a payment prove that the fee belongs to the same student.
  unique (school_id, id, student_id),
  unique (student_id, instalment_id),
  foreign key (school_id, student_id) references students (school_id, id),
  foreign key (school_id, year_id) references academic_years (school_id, id),
  foreign key (school_id, batch_id) references batches (school_id, id),
  foreign key (school_id, instalment_id) references fee_instalments (school_id, id) on delete set null (instalment_id),
  foreign key (school_id, late_for) references student_fees (school_id, id)
);
create index on student_fees (batch_id);

create table payments (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null,
  student_id uuid not null,
  amount_paise bigint not null check (amount_paise > 0),
  mode text not null check (mode in ('cash', 'upi', 'card', 'cheque', 'bank')),
  paid_on date not null,
  reference text not null default '',
  seq int not null,
  receipt_no text not null,
  -- School and student details as they were on the day, so an old receipt never changes.
  receipt jsonb not null,
  request_key uuid not null,
  received_by uuid not null references users,
  created_at timestamptz not null default now(),
  reversed_on date,
  reversed_by uuid references users,
  reverse_reason text,
  check ((reversed_on is null) = (reversed_by is null) and (reversed_on is null) = (reverse_reason is null)),
  unique (school_id, id, student_id),
  unique (school_id, seq),
  constraint payments_request unique (school_id, request_key),
  foreign key (school_id, student_id) references students (school_id, id)
);
create index on payments (school_id, paid_on);
create index on payments (student_id);
create table payment_allocations (
  school_id uuid not null,
  payment_id uuid not null,
  student_id uuid not null,
  student_fee_id uuid not null,
  amount_paise bigint not null check (amount_paise > 0),
  primary key (payment_id, student_fee_id),
  foreign key (school_id, payment_id, student_id) references payments (school_id, id, student_id),
  foreign key (school_id, student_fee_id, student_id) references student_fees (school_id, id, student_id)
);
create index on payment_allocations (student_fee_id);

create table fee_reductions (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null,
  student_fee_id uuid not null,
  kind text not null check (kind in ('discount', 'waiver')),
  amount_paise bigint not null check (amount_paise > 0),
  reason text not null,
  given_on date not null,
  given_by uuid not null references users,
  created_at timestamptz not null default now(),
  reversed_on date,
  reversed_by uuid references users,
  reverse_reason text,
  check ((reversed_on is null) = (reversed_by is null) and (reversed_on is null) = (reverse_reason is null)),
  foreign key (school_id, student_fee_id) references student_fees (school_id, id)
);
create index on fee_reductions (student_fee_id);
create index on fee_reductions (school_id, given_on);

-- Money going out. A salary has a staff member and the month it is for.
create table expenses (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references schools,
  category text not null,
  paid_to text not null,
  staff_id uuid,
  salary_month text check (salary_month ~ '^\d{4}-\d{2}$'),
  amount_paise bigint not null check (amount_paise > 0),
  mode text not null check (mode in ('cash', 'upi', 'card', 'cheque', 'bank')),
  paid_on date not null,
  note text not null default '',
  request_key uuid not null,
  paid_by uuid not null references users,
  created_at timestamptz not null default now(),
  reversed_on date,
  reversed_by uuid references users,
  reverse_reason text,
  check ((staff_id is null) = (salary_month is null)),
  check ((reversed_on is null) = (reversed_by is null) and (reversed_on is null) = (reverse_reason is null)),
  constraint expenses_request unique (school_id, request_key),
  foreign key (school_id, staff_id) references staff (school_id, id)
);
create index on expenses (school_id, paid_on);

-- What is still owed is always worked out here, never stored, so it cannot drift.
create view fee_balances with (security_invoker = true) as
  select f.*, coalesce(r.total, 0)::bigint as reduced_paise, coalesce(p.total, 0)::bigint as paid_paise,
    (f.amount_paise - coalesce(r.total, 0) - coalesce(p.total, 0))::bigint as due_paise
  from student_fees f
  left join lateral (select sum(x.amount_paise) as total from fee_reductions x where x.student_fee_id = f.id and x.reversed_on is null) r on true
  left join lateral (select sum(a.amount_paise) as total from payment_allocations a join payments y on y.id = a.payment_id
                     where a.student_fee_id = f.id and y.reversed_on is null) p on true
  where not f.is_cancelled;

do $$
declare t text;
begin
  foreach t in array array['fee_items', 'fee_instalments', 'fee_item_students', 'student_fees', 'payments', 'payment_allocations', 'fee_reductions', 'expenses'] loop
    execute format('alter table %I enable row level security', t);
    execute format('create policy one_school on %I using (school_id = current_school()) with check (school_id = current_school())', t);
    execute format('grant select, insert on %I to school_app', t);
  end loop;
  -- Money records can be reversed, but the database itself refuses any other change to them.
  foreach t in array array['payments', 'fee_reductions', 'expenses'] loop
    execute format('grant update (reversed_on, reversed_by, reverse_reason) on %I to school_app', t);
  end loop;
end $$;
grant update, delete on fee_items, fee_instalments, fee_item_students to school_app;
grant update on student_fees to school_app;
grant select on fee_balances to school_app;
