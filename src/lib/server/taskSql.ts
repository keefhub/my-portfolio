import "server-only";

// The task board's tables and statements. The app creates the tables on first use; the same statements are in
// supabase/migrations/20261208000000_task_columns.sql; the tasks table is in supabase/migrations/20261208010000_tasks.sql. Row level security has no policy on purpose. The sprints are the task_sprints table and the task_sprint_links table (one row per task in a sprint). The links of a task to notes and posts are the task_links table.

export const TASK_SCHEMA_STATEMENTS: readonly string[] = [
  "create table if not exists task_columns (seq bigint generated always as identity, id text primary key, name text not null, name_key text not null, created_at timestamptz not null default now())",
  "create unique index if not exists task_columns_name_key on task_columns (name_key)",
  "create table if not exists task_board (id text primary key, seeded_at timestamptz not null default now())",
  "alter table task_columns enable row level security",
  "alter table task_board enable row level security",
  "create table if not exists tasks (seq bigint generated always as identity, id text primary key, column_id text not null references task_columns (id) on delete restrict, title text not null, description text not null default '', priority text not null default 'medium' check (priority in ('low','medium','high','urgent')), due_date date, created_at timestamptz not null default now(), updated_at timestamptz not null default now())",
  "create index if not exists tasks_column_id on tasks (column_id)",
  "alter table tasks enable row level security",
  "alter table tasks add column if not exists position bigint",
  "alter table tasks add column if not exists points integer check (points is null or (points >= 0 and points <= 999))",
  "alter table tasks add column if not exists finished_on date",
  "alter table task_board add column if not exists done_column_id text references task_columns (id) on delete set null",
  "alter table task_board add column if not exists done_decided boolean not null default false",
  "create table if not exists task_repeats (task_id text primary key references tasks (id) on delete cascade, period text not null check (period in ('none','daily','weekly','monthly')), copied boolean not null default false)",
  "alter table task_repeats enable row level security",
  "create table if not exists task_sprints (seq bigint generated always as identity, id text primary key, name text not null, name_key text not null, start_date date not null, end_date date not null, created_at timestamptz not null default now(), check (end_date >= start_date))",
  "create unique index if not exists task_sprints_name_key on task_sprints (name_key)",
  "create table if not exists task_sprint_links (task_id text primary key references tasks (id) on delete cascade, sprint_id text not null references task_sprints (id) on delete cascade)",
  "create index if not exists task_sprint_links_sprint_id on task_sprint_links (sprint_id)",
  "alter table task_sprints enable row level security",
  "alter table task_sprint_links enable row level security",
  "create table if not exists task_links (seq bigint generated always as identity, id text primary key, task_id text not null references tasks (id) on delete cascade, kind text not null check (kind in ('note','post')), target_id text not null, title text not null, created_at timestamptz not null default now(), unique (task_id, kind, target_id))",
  "alter table task_links enable row level security",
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

// The tasks (supabase/migrations/20261208010000_tasks.sql). The due date is read as text and written through text, so the driver never makes a date object.
export const TASKS_LIST_SQL =
  "select id, column_id as \"columnId\", title, description, priority, to_char(due_date, 'YYYY-MM-DD') as \"dueDate\", to_char(finished_on, 'YYYY-MM-DD') as \"finishedOn\", points from tasks order by coalesce(position, seq), seq";

// Parameter: the limit. The most recently changed tasks first.
export const TASKS_RECENT_SQL =
  "select id, column_id as \"columnId\", title, description, priority, to_char(due_date, 'YYYY-MM-DD') as \"dueDate\", to_char(finished_on, 'YYYY-MM-DD') as \"finishedOn\", points from tasks order by updated_at desc, seq desc limit $1";

// Parameters: id, column id, title, description, priority, due date as text or null, points or null.
export const TASKS_INSERT_SQL =
  "insert into tasks (id, column_id, title, description, priority, due_date, points) values ($1, $2, $3, $4, $5, $6::text::date, $7::integer) returning id, column_id as \"columnId\", title, description, priority, to_char(due_date, 'YYYY-MM-DD') as \"dueDate\", to_char(finished_on, 'YYYY-MM-DD') as \"finishedOn\", points";

// Parameters: id, title, description, priority, due date as text or null, true when the body carried points, points or null.
export const TASKS_UPDATE_SQL =
  "update tasks set title = $2, description = $3, priority = $4, due_date = $5::text::date, points = case when $6::boolean then $7::integer else points end, updated_at = now() where id = $1 returning id, column_id as \"columnId\", title, description, priority, to_char(due_date, 'YYYY-MM-DD') as \"dueDate\", to_char(finished_on, 'YYYY-MM-DD') as \"finishedOn\", points";

// Parameter: id.
export const TASKS_DELETE_SQL = "delete from tasks where id = $1 returning id";

// No parameters. The board in board order, locked for the move.
export const TASKS_MOVE_READ_SQL = TASKS_LIST_SQL + " for update";

// Parameter: the column id.
export const TASKS_MOVE_COLUMN_SQL = "select id from task_columns where id = $1";

// Parameters: the task ids, their column ids, their places "1", "2", ... in board order. It never touches updated_at.
export const TASKS_MOVE_WRITE_SQL =
  "update tasks t set column_id = v.column_id, position = v.pos::bigint from unnest($1::text[], $2::text[], $3::text[]) as v(id, column_id, pos) where t.id = v.id";

// Parameters: $1 the task id, $2 the day as text. One row only when the task's column is the done column.
export const TASKS_ADD_FINISH_SQL =
  "update tasks set finished_on = $2::text::date from task_board b where tasks.id = $1 and b.id = 'board' and tasks.column_id = b.done_column_id returning to_char(tasks.finished_on, 'YYYY-MM-DD') as \"finishedOn\"";

// Parameters: $1 the task id, $2 the day as text or null.
export const TASKS_MOVE_FINISH_SQL = "update tasks set finished_on = $2::text::date where id = $1";

// No parameters. The done column of the board; no row means the board was never set up.
export const TASKS_DONE_READ_SQL = "select done_column_id as \"doneColumnId\" from task_board where id = 'board'";

// Parameter: $1 today's Singapore day as text. Runs once: marks the column named Done unless a mark exists, gives the day to the unfinished tasks in the marked column and sets the flag.
export const TASKS_DONE_DECIDE_SQL =
  "with done as (select id from task_columns where name_key = 'done'), decided as (update task_board set done_decided = true, done_column_id = coalesce(done_column_id, (select id from done)) where id = 'board' and done_decided = false returning done_column_id) update tasks set finished_on = $1::text::date where finished_on is null and column_id in (select done_column_id from decided)";

// No parameters. Locks the board row and reads the done column.
export const TASKS_DONE_LOCK_SQL = "select done_column_id as \"doneColumnId\" from task_board where id = 'board' for update";

// Parameter: $1 the column id or null. Moves the mark and settles the flag.
export const TASKS_DONE_SET_SQL = "update task_board set done_column_id = $1::text, done_decided = true where id = 'board'";

// Parameter: $1 the new done column id or null. Takes the finish date from every task outside that column.
export const TASKS_DONE_UNFINISH_SQL = "update tasks set finished_on = null where finished_on is not null and column_id is distinct from $1::text";

// Parameters: $1 the new done column id, $2 today's Singapore day as text. Gives the day to the tasks in that column that have none.
export const TASKS_DONE_FINISH_SQL = "update tasks set finished_on = $2::text::date where column_id = $1::text and finished_on is null";

// No parameters. The tasks that repeat.
export const TASKS_REPEAT_LIST_SQL = "select task_id as \"taskId\", period from task_repeats where period <> 'none' order by task_id";

// Parameters: $1 task id, $2 period. Saves the choice and leaves the copied flag.
export const TASKS_REPEAT_SET_SQL = "insert into task_repeats (task_id, period) values ($1, $2) on conflict (task_id) do update set period = excluded.period";

// Parameter: $1 task id. Locks and reads the row.
export const TASKS_REPEAT_READ_SQL = "select period, copied from task_repeats where task_id = $1 for update";

// Parameter: $1 task id. Marks the original as copied.
export const TASKS_REPEAT_DONE_SQL = "update task_repeats set period = 'none', copied = true where task_id = $1";

// Parameter: $1 the done column id. The first column in column order other than the done column.
export const TASKS_COPY_COLUMN_SQL = "select id from task_columns where id is distinct from $1::text order by seq limit 1";

// Parameters: $1 source task id, $2 new id, $3 column id, $4 the due date as text.
export const TASKS_COPY_INSERT_SQL =
  "insert into tasks (id, column_id, title, description, priority, due_date, points) select $2::text, $3::text, title, description, priority, $4::text::date, points from tasks where id = $1 returning id, column_id as \"columnId\", title, description, priority, to_char(due_date, 'YYYY-MM-DD') as \"dueDate\", to_char(finished_on, 'YYYY-MM-DD') as \"finishedOn\", points";

// Parameters: $1 source, $2 new id.
export const TASKS_COPY_TAGS_SQL = "insert into task_tag_links (task_id, tag_id) select $2::text, tag_id from task_tag_links where task_id = $1";

// Parameters: $1 source, $2 new id.
export const TASKS_COPY_ITEMS_SQL = "insert into task_checklist_items (id, task_id, text) select gen_random_uuid()::text, $2::text, text from task_checklist_items where task_id = $1 order by seq";

// Parameters: $1 new id, $2 period.
export const TASKS_COPY_REPEAT_SQL = "insert into task_repeats (task_id, period) values ($1, $2)";

// no parameters: newest start first, ties in creation order
export const TASKS_SPRINT_LIST_SQL = "select id, name, to_char(start_date, 'YYYY-MM-DD') as \"startDate\", to_char(end_date, 'YYYY-MM-DD') as \"endDate\" from task_sprints order by start_date desc, seq";
// no parameters
export const TASKS_SPRINT_LINKS_SQL = "select task_id as \"taskId\", sprint_id as \"sprintId\" from task_sprint_links order by task_id";
// $1 id, $2 name, $3 name key, $4 start day as text, $5 end day as text
export const TASKS_SPRINT_INSERT_SQL = "insert into task_sprints (id, name, name_key, start_date, end_date) values ($1, $2, $3, $4::text::date, $5::text::date) returning id, name, to_char(start_date, 'YYYY-MM-DD') as \"startDate\", to_char(end_date, 'YYYY-MM-DD') as \"endDate\"";
// $1 id
export const TASKS_SPRINT_DELETE_SQL = "delete from task_sprints where id = $1 returning id";
// $1 id: takes a share lock so the sprint cannot be deleted while the task save that names it is open
export const TASKS_SPRINT_EXISTS_SQL = "select id from task_sprints where id = $1 for share";
// $1 task id, $2 sprint id
export const TASKS_SPRINT_SET_SQL = "insert into task_sprint_links (task_id, sprint_id) values ($1, $2) on conflict (task_id) do update set sprint_id = excluded.sprint_id";
// $1 task id
export const TASKS_SPRINT_CLEAR_SQL = "delete from task_sprint_links where task_id = $1";

// no parameters: creation order
export const TASKS_LINK_LIST_SQL = "select id, task_id as \"taskId\", kind, target_id as \"targetId\", title from task_links order by seq";
// $1 task id
export const TASKS_LINK_TASK_SQL = "select id from tasks where id = $1";
// $1 task id, $2 kind, $3 target id
export const TASKS_LINK_DUPLICATE_SQL = "select id from task_links where task_id = $1 and kind = $2 and target_id = $3";
// $1 id, $2 task id, $3 kind, $4 target id, $5 title: no row when the task already holds 50
export const TASKS_LINK_INSERT_SQL = "insert into task_links (id, task_id, kind, target_id, title) select $1::text, $2::text, $3::text, $4::text, $5::text where (select count(*) from task_links where task_id = $2::text) < 50 returning id, task_id as \"taskId\", kind, target_id as \"targetId\", title";
// $1 id
export const TASKS_LINK_DELETE_SQL = "delete from task_links where id = $1 returning id";
// $1 source task id, $2 new task id: the copy's own rows, same order
export const TASKS_COPY_LINKS_SQL = "insert into task_links (id, task_id, kind, target_id, title) select gen_random_uuid()::text, $2::text, kind, target_id, title from task_links where task_id = $1 order by seq";
