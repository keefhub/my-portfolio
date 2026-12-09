-- Task notes: the dated notes of a task on the Tasks board, one row per note.
-- The app also creates this table on first use (src/lib/server/taskNoteSql.ts), so the statements are safe to run twice.
-- This file inserts nothing. The foreign key cascades, so deleting a task removes its notes.
-- Row level security is on with no policy on purpose: only the server, with the service connection, reads or writes it.

create table if not exists task_notes (seq bigint generated always as identity, id text primary key, task_id text not null references tasks (id) on delete cascade, body text not null check (char_length(body) between 1 and 5000), note_day date not null, edited boolean not null default false, created_at timestamptz not null default now());

create index if not exists task_notes_task_id on task_notes (task_id);

alter table task_notes enable row level security;
