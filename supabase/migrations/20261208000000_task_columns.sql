-- Task board columns: the columns of the owner's Tasks board, and one marker row that the starting columns were set up.
-- The app also creates these tables on first use (src/lib/server/taskSql.ts), so every statement is safe to run twice.
-- This file inserts nothing: the app, not this file, sets up the three starting columns on the first read.
-- Row level security has no policy on purpose: only the server's own connection reads the tables.

create table if not exists task_columns (seq bigint generated always as identity, id text primary key, name text not null, name_key text not null, created_at timestamptz not null default now());
create unique index if not exists task_columns_name_key on task_columns (name_key);
create table if not exists task_board (id text primary key, seeded_at timestamptz not null default now());
alter table task_columns enable row level security;
alter table task_board enable row level security;
