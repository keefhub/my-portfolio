import "server-only";

// The checklist items' table and statements. The app creates the table on first use; the same statements are in
// supabase/migrations/20261208040000_task_checklist_items.sql. Row level security has no policy on purpose.

export const TASK_CHECKLIST_SCHEMA_STATEMENTS: readonly string[] = [
  "create table if not exists task_checklist_items (seq bigint generated always as identity, id text primary key, task_id text not null references tasks (id) on delete cascade, text text not null check (char_length(text) between 1 and 200), done boolean not null default false, created_at timestamptz not null default now())",
  "create index if not exists task_checklist_items_task_id on task_checklist_items (task_id)",
  "alter table task_checklist_items enable row level security",
];

// No parameters.
export const ITEMS_LIST_SQL = "select id, task_id as \"taskId\", text, done from task_checklist_items order by seq";

// Parameter: task id.
export const TASK_LOCK_SQL = "select id from tasks where id = $1 for update";

// Parameter: task id.
export const ITEMS_COUNT_SQL = "select count(*)::int as count from task_checklist_items where task_id = $1";

// Parameters: id, task id, text.
export const ITEM_INSERT_SQL = "insert into task_checklist_items (id, task_id, text) values ($1, $2, $3) returning id, task_id as \"taskId\", text, done";

// Parameters: id, text.
export const ITEM_TEXT_SQL = "update task_checklist_items set text = $2 where id = $1 returning id, task_id as \"taskId\", text, done";

// Parameters: id, done (boolean).
export const ITEM_DONE_SQL = "update task_checklist_items set done = $2 where id = $1 returning id, task_id as \"taskId\", text, done";

// Parameter: id.
export const ITEM_DELETE_SQL = "delete from task_checklist_items where id = $1 returning id";
