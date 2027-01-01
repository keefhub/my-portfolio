-- The pieces of each task's text (title, description, checklist items and notes) with the numbers the search service returned.
-- A piece counts as searchable only while task_hash equals the fingerprint of the task's current text.
-- The app also creates this table on first use, in src/lib/server/taskSearchSql.ts.
-- There is no foreign key to tasks on purpose, so a task save or delete never waits on this table.
-- Row level security is on with no policy, and there is no index on the numbers.
create extension if not exists vector;
create table if not exists task_search_parts (task_id text not null, ordinal integer not null, heading_path text not null, content text not null, task_hash text not null, model text not null, dimensions integer not null, embedding vector(1024) not null, created_at timestamptz not null default now(), primary key (task_id, ordinal));
alter table task_search_parts enable row level security;
