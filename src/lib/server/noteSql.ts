import "server-only";

export const NOTE_SCHEMA_STATEMENTS: readonly string[] = [
  `create table if not exists study_notes (seq bigint generated always as identity, id text primary key, title text not null, course text not null, body text not null, saved_at timestamptz not null default now())`,
  `alter table study_notes enable row level security`,
  `alter table study_notes add column if not exists parent_id text references study_notes(id)`,
  `create index if not exists study_notes_parent_idx on study_notes (parent_id)`,
];
export const NOTE_LIST_SQL = `select id, title, course, parent_id from study_notes order by saved_at desc, seq desc`;
export const NOTE_READ_ONE_SQL = `select id, title, course, body, parent_id from study_notes where id = $1`;
