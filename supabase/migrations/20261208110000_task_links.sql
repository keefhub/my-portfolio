-- Task links: the link from a task to one study note or one blog post (kind, the note's id or the post's address, and the title as it was when linked).
-- The app also creates this table on first use (src/lib/server/taskSql.ts), so the statements are safe to run twice.
-- This file inserts and rewrites nothing: every task from before has no link.

create table if not exists task_links (seq bigint generated always as identity, id text primary key, task_id text not null references tasks (id) on delete cascade, kind text not null check (kind in ('note','post')), target_id text not null, title text not null, created_at timestamptz not null default now(), unique (task_id, kind, target_id));
alter table task_links enable row level security;
