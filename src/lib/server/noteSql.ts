import "server-only";

export const NOTE_SCHEMA_STATEMENTS: readonly string[] = [
  `create table if not exists study_notes (seq bigint generated always as identity, id text primary key, title text not null, course text not null, body text not null, saved_at timestamptz not null default now())`,
  `alter table study_notes enable row level security`,
];
export const NOTE_LIST_SQL = `select id, title, course from study_notes order by saved_at desc, seq desc`;
export const NOTE_READ_ONE_SQL = `select id, title, course, body from study_notes where id = $1`;
export const NOTE_INSERT_SQL = `insert into study_notes (id, title, course, body) values ($1, $2, $3, $4) returning id`;
export const NOTE_UPDATE_SQL = `update study_notes set title = $2, course = $3, body = $4, saved_at = now() where id = $1 returning id`;
export const NOTE_DELETE_SQL = `delete from study_notes where id = $1 returning id`;
