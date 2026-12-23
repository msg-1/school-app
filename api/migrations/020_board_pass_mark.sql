-- The school's own pass mark for one board. Empty means the usual one from the exam rules.
alter table courses add pass_percent int check (pass_percent between 0 and 100);
