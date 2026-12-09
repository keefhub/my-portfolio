-- Task sprints: a sprint (name, start day, end day) of the Tasks board and the link that puts a task in at most one sprint.
-- The app also creates these tables on first use (src/lib/server/taskSql.ts), so the statements are safe to run twice.
-- This file inserts and rewrites nothing: every task from before has no membership, which means no sprint.

create table if not exists task_sprints (seq bigint generated always as identity, id text primary key, name text not null, name_key text not null, start_date date not null, end_date date not null, created_at timestamptz not null default now(), check (end_date >= start_date));
create unique index if not exists task_sprints_name_key on task_sprints (name_key);
create table if not exists task_sprint_links (task_id text primary key references tasks (id) on delete cascade, sprint_id text not null references task_sprints (id) on delete cascade);
create index if not exists task_sprint_links_sprint_id on task_sprint_links (sprint_id);
alter table task_sprints enable row level security;
alter table task_sprint_links enable row level security;
