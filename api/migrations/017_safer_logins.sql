-- The second login step of a platform owner: the secret shared with their authenticator app, and the last code used, because each works once.
alter table users add totp_secret text, add totp_last bigint not null default 0;
-- A temporary password that nobody used stops working after a while.
alter table users add temporary_since timestamptz not null default now();
grant insert (totp_secret, totp_last, temporary_since), update (totp_secret, totp_last, temporary_since) on users to school_app;
