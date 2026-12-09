-- Task time: the time entries of a task (task_time_entries, one row per entry) and its running timer (task_timers, at most one row per task).
-- The app also creates these tables on first use (src/lib/server/taskTimeSql.ts), so the statements are safe to run twice.
-- This file inserts nothing. Both foreign keys cascade, so deleting a task removes its entries and its running timer.
-- Row level security is on with no policy on purpose: only the server, with the service connection, reads or writes them.

create table if not exists task_time_entries (seq bigint generated always as identity, id text primary key, task_id text not null references tasks (id) on delete cascade, minutes integer not null check (minutes >= 0), entry_day date not null, created_at timestamptz not null default now());

create index if not exists task_time_entries_task_id on task_time_entries (task_id);

alter table task_time_entries enable row level security;

create table if not exists task_timers (task_id text primary key references tasks (id) on delete cascade, started_at timestamptz not null);

alter table task_timers enable row level security;
