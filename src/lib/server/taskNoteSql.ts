import "server-only";

// The dated notes' table and statements. The app creates the table on first use; the same statements are in
// supabase/migrations/20261208050000_task_notes.sql. Row level security has no policy on purpose.

export const TASK_NOTE_SCHEMA_STATEMENTS: readonly string[] = [
  "create table if not exists task_notes (seq bigint generated always as identity, id text primary key, task_id text not null references tasks (id) on delete cascade, body text not null check (char_length(body) between 1 and 5000), note_day date not null, edited boolean not null default false, created_at timestamptz not null default now())",
  "create index if not exists task_notes_task_id on task_notes (task_id)",
  "alter table task_notes enable row level security",
];

// No parameters.
export const NOTES_LIST_SQL = "select id, task_id as \"taskId\", body as text, to_char(note_day, 'YYYY-MM-DD') as \"date\", edited from task_notes order by note_day desc, seq desc";

// Parameter: task id.
export const NOTE_TASK_LOCK_SQL = "select id from tasks where id = $1 for update";

// Parameter: task id.
export const NOTES_COUNT_SQL = "select count(*)::int as count from task_notes where task_id = $1";

// Parameters: id, task id, text, the day as YYYY-MM-DD text.
export const NOTE_INSERT_SQL = "insert into task_notes (id, task_id, body, note_day) values ($1, $2, $3, $4::date) returning id, task_id as \"taskId\", body as text, to_char(note_day, 'YYYY-MM-DD') as \"date\", edited";

// Parameters: id, trimmed text.
export const NOTE_UPDATE_SQL = "update task_notes set body = $2, edited = edited or body <> $2 where id = $1 returning id, task_id as \"taskId\", body as text, to_char(note_day, 'YYYY-MM-DD') as \"date\", edited";

// Parameter: id.
export const NOTE_DELETE_SQL = "delete from task_notes where id = $1 returning id";
