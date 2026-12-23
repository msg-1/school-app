-- What a parent writes is for the class teacher and the office. The class teacher can show one message to the other teachers of the section.
alter table diary_messages add for_teachers boolean not null default false;
grant update (for_teachers) on diary_messages to school_app;
