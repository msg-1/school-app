-- Marked in the yearly review: this student leaves when the year ends. The exit is recorded when the next year starts.
alter table enrolments add leaves_after boolean not null default false;
