-- Task checklist items: the items of a task's checklist on the Tasks board, one row per item.
-- The app also creates this table on first use (src/lib/server/taskChecklistSql.ts), so the statements are safe to run twice.
-- This file inserts nothing. The foreign key cascades, so deleting a task removes its items.
-- Row level security is on with no policy on purpose: only the server, with the service connection, reads or writes it.

create table if not exists task_checklist_items (seq bigint generated always as identity, id text primary key, task_id text not null references tasks (id) on delete cascade, text text not null check (char_length(text) between 1 and 200), done boolean not null default false, created_at timestamptz not null default now());

create index if not exists task_checklist_items_task_id on task_checklist_items (task_id);

alter table task_checklist_items enable row level security;
