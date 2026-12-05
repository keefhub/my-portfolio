import "server-only";

export const NOTE_SEARCH_SCHEMA_STATEMENTS: readonly string[] = [
  "create extension if not exists vector",
  "create table if not exists study_note_parts (note_id text not null references study_notes(id) on delete cascade, ordinal integer not null, heading_path text not null, content text not null, note_hash text not null, model text not null, dimensions integer not null, embedding vector(1024) not null, created_at timestamptz not null default now(), primary key (note_id, ordinal))",
  "alter table study_note_parts enable row level security",
];

// proved on PostgreSQL 16 + pgvector 0.6.0 (impact.md Safety facts)
export const NOTE_SEARCH_STATES_SQL = `select n.id, exists (select 1 from study_note_parts p where p.note_id = n.id and p.model = $1 and p.dimensions = $2 and p.note_hash = encode(sha256(convert_to(n.title || E'\\n' || n.body, 'UTF8')), 'hex')) as searchable from study_notes n order by n.saved_at desc, n.seq desc`;
export const NOTE_PARTS_GUARD_SQL = `select 1 from study_notes where id = $1 and title = $2 and body = $3 for update`;
export const NOTE_PARTS_DELETE_SQL = `delete from study_note_parts where note_id = $1`;
export const NOTE_PARTS_INSERT_SQL = `insert into study_note_parts (note_id, ordinal, heading_path, content, note_hash, model, dimensions, embedding) select $1, t.ordinal, t."headingPath", t.content, $2, $3, $4, t.embedding::text::vector from jsonb_to_recordset($5::text::jsonb) as t(ordinal int, "headingPath" text, content text, embedding jsonb)`;
