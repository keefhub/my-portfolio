-- Tasks: the tasks of the owner's Tasks board, each in one column. The column's foreign key restricts deletes, so a column that holds a task cannot be removed.
-- The app also creates this table on first use (src/lib/server/taskSql.ts), so every statement is safe to run twice.
-- This file inserts nothing.
-- Row level security has no policy on purpose: only the server's own connection reads the table.

create table if not exists tasks (seq bigint generated always as identity, id text primary key, column_id text not null references task_columns (id) on delete restrict, title text not null, description text not null default '', priority text not null default 'medium' check (priority in ('low','medium','high','urgent')), due_date date, created_at timestamptz not null default now(), updated_at timestamptz not null default now());
create index if not exists tasks_column_id on tasks (column_id);
alter table tasks enable row level security;
