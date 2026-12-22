-- A board or stream has other names too, knows which ready-made one it came from, and can stop after a year.
alter table courses add other_names text not null default '', add template_key text, add last_year_id uuid,
  add constraint courses_template unique (school_id, template_key),
  add foreign key (school_id, last_year_id) references academic_years (school_id, id);
update courses c set other_names = x.other, template_key = x.key from (values
  ('Pre-Primary', 'pre-primary', 'Kindergarten, KG'), ('Primary', 'primary', 'Lower Primary, Classes 1-5'), ('Middle School', 'middle', 'Upper Primary, Classes 6-8'),
  ('Secondary', 'secondary', 'High School, Classes 9-10'), ('Senior Secondary Science', 'science', '10+2 Science, Classes 11-12'),
  ('Senior Secondary Commerce', 'commerce', '10+2 Commerce, Classes 11-12'), ('Senior Secondary Humanities', 'humanities', '10+2 Arts, Classes 11-12')) as x (name, key, other)
where c.name = x.name;
