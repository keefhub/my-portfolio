-- Task tags: the owner's tags for the Tasks board, and the links between a task and its tags. Both links' foreign keys cascade, so deleting a tag or a task removes its links.
-- The app also creates these tables on first use (src/lib/server/taskTagSql.ts), so every statement is safe to run twice.
-- This file inserts nothing.
-- Row level security has no policy on purpose: only the server's own connection reads the tables.

create table if not exists task_tags (seq bigint generated always as identity, id text primary key, name text not null, name_key text not null, colour smallint not null check (colour between 1 and 8), created_at timestamptz not null default now());
create unique index if not exists task_tags_name_key on task_tags (name_key);
create table if not exists task_tag_links (task_id text not null references tasks (id) on delete cascade, tag_id text not null references task_tags (id) on delete cascade, created_at timestamptz not null default now(), primary key (task_id, tag_id));
create index if not exists task_tag_links_tag_id on task_tag_links (tag_id);
alter table task_tags enable row level security;
alter table task_tag_links enable row level security;
