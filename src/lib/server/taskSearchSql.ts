import "server-only";

// The pieces of a task's text and the numbers the search service returned for them; no foreign key to tasks on purpose.
// The same statements are in supabase/migrations/20261209030000_task_search_parts.sql.
export const TASK_SEARCH_SCHEMA_STATEMENTS: readonly string[] = [
  "create extension if not exists vector",
  "create table if not exists task_search_parts (task_id text not null, ordinal integer not null, heading_path text not null, content text not null, task_hash text not null, model text not null, dimensions integer not null, embedding vector(1024) not null, created_at timestamptz not null default now(), primary key (task_id, ordinal))",
  "alter table task_search_parts enable row level security",
];

// The fingerprint of a task's current text over the alias t of tasks; equal to taskHashOf in taskSearchText.ts.
export const TASK_HASH_SQL = `encode(sha256(convert_to(t.title || E'\\n' || t.description || E'\\n' || coalesce((select string_agg(i.text, E'\\n' order by i.seq) from task_checklist_items i where i.task_id = t.id), '') || E'\\n' || coalesce((select string_agg(n.body, E'\\n' order by n.seq) from task_notes n where n.task_id = t.id), ''), 'UTF8')), 'hex')`;

// Parameters: model, dimensions.
export const TASK_SEARCH_STATES_SQL = `select t.id, exists (select 1 from task_search_parts p where p.task_id = t.id and p.model = $1 and p.dimensions = $2 and p.task_hash = ${TASK_HASH_SQL}) as searchable from tasks t order by t.seq`;

export const TASK_PARTS_ORPHANS_SQL = `delete from task_search_parts where task_id not in (select id from tasks)`;

// Parameters: task id.
export const TASK_PARTS_DELETE_SQL = `delete from task_search_parts where task_id = $1`;

// Parameters: task id, fingerprint, model, dimensions, the pieces as the text of a JSON array.
export const TASK_PARTS_INSERT_SQL = `insert into task_search_parts (task_id, ordinal, heading_path, content, task_hash, model, dimensions, embedding) select $1, t.ordinal, t."headingPath", t.content, $2, $3, $4, t.embedding::text::vector from jsonb_to_recordset($5::text::jsonb) as t(ordinal int, "headingPath" text, content text, embedding jsonb) on conflict (task_id, ordinal) do update set heading_path = excluded.heading_path, content = excluded.content, task_hash = excluded.task_hash, model = excluded.model, dimensions = excluded.dimensions, embedding = excluded.embedding`;

// Parameters: task id.
export const TASK_READ_SQL = `select t.title, t.description, coalesce((select jsonb_agg(i.text order by i.seq) from task_checklist_items i where i.task_id = t.id), '[]'::jsonb) as items, coalesce((select jsonb_agg(n.body order by n.seq) from task_notes n where n.task_id = t.id), '[]'::jsonb) as notes from tasks t where t.id = $1`;

export const TASK_IDS_SQL = `select id from tasks`;
