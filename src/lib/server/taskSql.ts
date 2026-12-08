import "server-only";

// The task board's tables and statements. The app creates the tables on first use; the same statements are in
// supabase/migrations/20261208000000_task_columns.sql. Row level security has no policy on purpose.

export const TASK_SCHEMA_STATEMENTS: readonly string[] = [
  "create table if not exists task_columns (seq bigint generated always as identity, id text primary key, name text not null, name_key text not null, created_at timestamptz not null default now())",
  "create unique index if not exists task_columns_name_key on task_columns (name_key)",
  "create table if not exists task_board (id text primary key, seeded_at timestamptz not null default now())",
  "alter table task_columns enable row level security",
  "alter table task_board enable row level security",
];

export const TASK_LIST_SQL = "select id, name from task_columns order by seq";

// Parameters: three new ids, in the order of the starting columns. Inserts the marker row and, only when that row was new, the three columns.
export const TASK_SEED_SQL =
  "with first as (insert into task_board (id) values ('board') on conflict (id) do nothing returning id) insert into task_columns (id, name, name_key) select v.id, v.name, v.name_key from first, (values (1, $1::text, 'To do', 'to do'), (2, $2::text, 'In progress', 'in progress'), (3, $3::text, 'Done', 'done')) as v(n, id, name, name_key) order by v.n";

// Parameters: id, name, name key.
export const TASK_INSERT_SQL = "insert into task_columns (id, name, name_key) values ($1, $2, $3) returning id, name";

// Parameters: id, name, name key.
export const TASK_RENAME_SQL = "update task_columns set name = $2, name_key = $3 where id = $1 returning id, name";

// Parameter: id.
export const TASK_DELETE_SQL = "delete from task_columns where id = $1 returning id";
