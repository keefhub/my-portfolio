import "server-only";

// The task tags' tables and statements. The app creates the tables on first use; the same statements are in
// supabase/migrations/20261208020000_task_tags.sql. Row level security has no policy on purpose.

export const TASK_TAG_SCHEMA_STATEMENTS: readonly string[] = [
  "create table if not exists task_tags (seq bigint generated always as identity, id text primary key, name text not null, name_key text not null, colour smallint not null check (colour between 1 and 8), created_at timestamptz not null default now())",
  "create unique index if not exists task_tags_name_key on task_tags (name_key)",
  "create table if not exists task_tag_links (task_id text not null references tasks (id) on delete cascade, tag_id text not null references task_tags (id) on delete cascade, created_at timestamptz not null default now(), primary key (task_id, tag_id))",
  "create index if not exists task_tag_links_tag_id on task_tag_links (tag_id)",
  "alter table task_tags enable row level security",
  "alter table task_tag_links enable row level security",
];

export const TAGS_LIST_SQL = "select id, name, colour from task_tags order by seq";

export const LINKS_LIST_SQL = "select task_id as \"taskId\", tag_id as \"tagId\" from task_tag_links";

// Parameters: id, name, name key, colour.
export const TAG_INSERT_SQL = "insert into task_tags (id, name, name_key, colour) values ($1, $2, $3, $4) returning id, name, colour";

// Parameters: id, name, name key, colour.
export const TAG_UPDATE_SQL = "update task_tags set name = $2, name_key = $3, colour = $4 where id = $1 returning id, name, colour";

// Parameter: id.
export const TAG_DELETE_SQL = "delete from task_tags where id = $1 returning id";

// The four statements of one task's tag save, run in one transaction in this order.
// Parameter: task id.
export const TASK_EXISTS_SQL = "select id from tasks where id = $1";

// Parameter: the tag ids as a text array.
export const TAGS_EXIST_SQL = "select id from task_tags where id = any($1::text[])";

// Parameter: task id.
export const LINKS_DELETE_FOR_TASK_SQL = "delete from task_tag_links where task_id = $1";

// Parameters: task id, the tag ids as a text array.
export const LINKS_INSERT_SQL = "insert into task_tag_links (task_id, tag_id) select $1, id from task_tags where id = any($2::text[])";

// Parameter: task id. The tag ids of the task in the order of the tags.
export const TASK_TAG_IDS_SQL = "select l.tag_id as \"tagId\" from task_tag_links l join task_tags t on t.id = l.tag_id where l.task_id = $1 order by t.seq";
