-- The day the daily task reminder was last sent (Singapore day); one row, no policy on purpose.
create table if not exists reminder_runs (id text primary key, last_sent_on date not null);
alter table reminder_runs enable row level security;
