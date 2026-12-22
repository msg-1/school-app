-- Stage 5: syllabus, question bank, online tests, exams, marks and report cards.

create table chapters (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null,
  subject_id uuid not null,
  title text not null,
  created_at timestamptz not null default now(),
  unique (school_id, id),
  constraint chapters_title unique (subject_id, title),
  foreign key (school_id, subject_id) references subjects (school_id, id)
);
create table questions (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null,
  chapter_id uuid not null,
  body text not null,
  options text[] not null check (cardinality(options) between 2 and 6),
  -- Position of the right option, from 0.
  answer int not null check (answer >= 0 and answer < cardinality(options)),
  marks int not null check (marks between 1 and 100),
  created_at timestamptz not null default now(),
  foreign key (school_id, chapter_id) references chapters (school_id, id)
);
create index on questions (chapter_id);

create table tests (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null,
  batch_id uuid not null,
  subject_id uuid not null,
  title text not null,
  last_date date not null,
  created_by uuid not null references users,
  created_at timestamptz not null default now(),
  unique (school_id, id),
  foreign key (school_id, batch_id) references batches (school_id, id),
  foreign key (school_id, subject_id) references subjects (school_id, id)
);
create index on tests (batch_id);
-- A copy, so changing the question bank later never changes a test that was given.
create table test_questions (
  school_id uuid not null,
  test_id uuid not null,
  position int not null,
  body text not null,
  options text[] not null,
  answer int not null check (answer >= 0 and answer < cardinality(options)),
  marks int not null,
  primary key (test_id, position),
  foreign key (school_id, test_id) references tests (school_id, id) on delete cascade
);
-- Only the answers are kept. The score is always worked out, so correcting a wrong key corrects everyone.
create table submissions (
  school_id uuid not null,
  test_id uuid not null,
  student_id uuid not null,
  answers int[] not null,
  submitted_by uuid not null references users,
  submitted_at timestamptz not null default now(),
  primary key (test_id, student_id),
  foreign key (school_id, test_id) references tests (school_id, id),
  foreign key (school_id, student_id) references students (school_id, id)
);

create table exams (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null,
  year_id uuid not null,
  name text not null,
  -- Share of the year's result, in percent. 0 means it does not count.
  weight int not null check (weight between 0 and 100),
  created_at timestamptz not null default now(),
  unique (school_id, id),
  constraint exams_name unique (year_id, name),
  foreign key (school_id, year_id) references academic_years (school_id, id)
);
create table exam_papers (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null,
  exam_id uuid not null,
  batch_id uuid not null,
  subject_id uuid not null,
  theory_max int not null check (theory_max between 0 and 1000),
  internal_max int not null check (internal_max between 0 and 1000),
  check (theory_max + internal_max > 0),
  unique (school_id, id),
  unique (exam_id, batch_id, subject_id),
  foreign key (school_id, exam_id) references exams (school_id, id) on delete cascade,
  foreign key (school_id, batch_id) references batches (school_id, id),
  foreign key (school_id, subject_id) references subjects (school_id, id)
);
create table exam_marks (
  school_id uuid not null,
  paper_id uuid not null,
  student_id uuid not null,
  status text not null check (status in ('present', 'absent', 'excused')),
  theory numeric(5, 1) not null default 0 check (theory >= 0),
  internal numeric(5, 1) not null default 0 check (internal >= 0),
  primary key (paper_id, student_id),
  foreign key (school_id, paper_id) references exam_papers (school_id, id),
  foreign key (school_id, student_id) references students (school_id, id)
);
create index on exam_marks (student_id);
-- One for each student and exam, or for the whole year when exam_id is empty.
-- `data` is everything on the printed card, fixed when it is published.
create table report_cards (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null,
  student_id uuid not null,
  year_id uuid not null,
  exam_id uuid,
  batch_id uuid not null,
  remark text not null default '',
  data jsonb,
  published_at timestamptz,
  check ((data is null) = (published_at is null)),
  unique nulls not distinct (student_id, year_id, exam_id),
  foreign key (school_id, student_id) references students (school_id, id),
  foreign key (school_id, year_id) references academic_years (school_id, id),
  foreign key (school_id, exam_id) references exams (school_id, id),
  foreign key (school_id, batch_id) references batches (school_id, id)
);
create index on report_cards (batch_id);

do $$
declare t text;
begin
  foreach t in array array['chapters', 'questions', 'tests', 'test_questions', 'submissions', 'exams', 'exam_papers', 'exam_marks', 'report_cards'] loop
    execute format('alter table %I enable row level security', t);
    execute format('create policy one_school on %I using (school_id = current_school()) with check (school_id = current_school())', t);
    execute format('grant select, insert, update, delete on %I to school_app', t);
  end loop;
end $$;
-- What a student handed in is never changed.
revoke update, delete on submissions from school_app;
revoke delete on report_cards from school_app;
