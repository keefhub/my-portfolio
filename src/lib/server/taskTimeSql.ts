import "server-only";

// The time entries' and running timers' tables and statements. The app creates the tables on first use; the same
// statements are in supabase/migrations/20261208060000_task_time.sql. Row level security has no policy on purpose.

export const TASK_TIME_SCHEMA_STATEMENTS: readonly string[] = [
  "create table if not exists task_time_entries (seq bigint generated always as identity, id text primary key, task_id text not null references tasks (id) on delete cascade, minutes integer not null check (minutes >= 0), entry_day date not null, created_at timestamptz not null default now())",
  "create index if not exists task_time_entries_task_id on task_time_entries (task_id)",
  "alter table task_time_entries enable row level security",
  "create table if not exists task_timers (task_id text primary key references tasks (id) on delete cascade, started_at timestamptz not null)",
  "alter table task_timers enable row level security",
];

// No parameters.
export const TIME_ENTRIES_LIST_SQL = "select id, task_id as \"taskId\", minutes, to_char(entry_day, 'YYYY-MM-DD') as \"date\" from task_time_entries order by entry_day desc, seq desc";

// No parameters.
export const TIME_TIMERS_LIST_SQL = "select task_id as \"taskId\", to_char(started_at at time zone 'UTC', 'YYYY-MM-DD\"T\"HH24:MI:SS.MS\"Z\"') as \"startedAt\" from task_timers order by started_at, task_id";

// Parameter: task id.
export const TIME_TASK_LOCK_SQL = "select id from tasks where id = $1 for update";

// Parameter: task id.
export const TIME_COUNT_SQL = "select count(*)::int as count from task_time_entries where task_id = $1";

// Parameters: id, task id, minutes, the day as YYYY-MM-DD text.
export const TIME_ENTRY_INSERT_SQL = "insert into task_time_entries (id, task_id, minutes, entry_day) values ($1, $2, $3, $4::date) returning id, task_id as \"taskId\", minutes, to_char(entry_day, 'YYYY-MM-DD') as \"date\"";

// Parameters: task id, the instant as ISO text.
export const TIMER_START_SQL = "insert into task_timers (task_id, started_at) values ($1, $2::timestamptz) on conflict (task_id) do nothing returning task_id as \"taskId\", to_char(started_at at time zone 'UTC', 'YYYY-MM-DD\"T\"HH24:MI:SS.MS\"Z\"') as \"startedAt\"";

// Parameter: task id.
export const TIMER_READ_SQL = "select to_char(started_at at time zone 'UTC', 'YYYY-MM-DD\"T\"HH24:MI:SS.MS\"Z\"') as \"startedAt\" from task_timers where task_id = $1";

// Parameter: task id.
export const TIMER_DELETE_SQL = "delete from task_timers where task_id = $1";

// Parameter: id.
export const TIME_ENTRY_DELETE_SQL = "delete from task_time_entries where id = $1 returning id";
