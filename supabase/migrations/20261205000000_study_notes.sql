-- Study notes: the owner's notes, each with a title, a course and its text.
-- The app also creates this table on first use (src/lib/server/noteSql.ts), so both statements are safe to run twice.
-- Row level security has no policy on purpose: only the server's own connection reads the table.

create table if not exists study_notes (seq bigint generated always as identity, id text primary key, title text not null, course text not null, body text not null, saved_at timestamptz not null default now());

alter table study_notes enable row level security;
