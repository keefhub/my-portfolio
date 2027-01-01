-- Task repeats: a task's Repeats choice on the Tasks board and the fact that its copy was already made (one row per task).
-- The app also creates this table on first use (src/lib/server/taskSql.ts), so the statements are safe to run twice.
-- This file inserts and rewrites nothing: every task from before has no row, which means it does not repeat.

create table if not exists task_repeats (task_id text primary key references tasks (id) on delete cascade, period text not null check (period in ('none','daily','weekly','monthly')), copied boolean not null default false);
alter table task_repeats enable row level security;
