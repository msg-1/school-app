-- How a subject is marked and passed, where a board has its own rule. The defaults mean: as usual.
alter table subjects
  add pass_percent int check (pass_percent between 0 and 100),
  -- total: theory and internal together. both: each of them, and together. theory: the written paper alone.
  add pass_on text not null default 'total' check (pass_on in ('total', 'both', 'theory')),
  -- Shown as a grade, and left out of the percentage and the result.
  add grade_only boolean not null default false,
  -- Papers with the same name here count as one subject, such as Physics, Chemistry and Biology as Science.
  add part_of text not null default '',
  add theory_max int check (theory_max between 0 and 1000),
  add internal_max int check (internal_max between 0 and 1000),
  add constraint subjects_max check ((theory_max is null) = (internal_max is null) and theory_max + internal_max > 0);
