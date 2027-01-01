-- Note search parts: each study note is cut along its headings and every part keeps its numbers (a 1024-number vector).
-- The vector extension is switched on first; the parts table follows and is removed with its note.
-- The app also creates this table on first use (src/lib/server/noteSearchSql.ts), so every statement is safe to run twice.
-- Row level security has no policy on purpose: only the server's own connection reads the table.
-- No index is built on the numbers: the database's index limit is below the part size, and a search reads them in order.

create extension if not exists vector;

create table if not exists study_note_parts (note_id text not null references study_notes(id) on delete cascade, ordinal integer not null, heading_path text not null, content text not null, note_hash text not null, model text not null, dimensions integer not null, embedding vector(1024) not null, created_at timestamptz not null default now(), primary key (note_id, ordinal));

alter table study_note_parts enable row level security;
