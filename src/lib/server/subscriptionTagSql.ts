import "server-only";

// The subscription tags' table and statements. The app creates the table on first use; the same statements are in
// supabase/migrations/20261213010000_subscription_tags.sql. Row level security has no policy on purpose.

export const SUBSCRIPTION_TAG_SCHEMA_STATEMENTS: readonly string[] = [
  "create table if not exists subscription_tags (seq bigint generated always as identity, id text primary key, name text not null, name_key text not null, created_at timestamptz not null default now())",
  "create unique index if not exists subscription_tags_name_key on subscription_tags (name_key)",
  "alter table subscription_tags enable row level security",
];

export const SUBSCRIPTION_TAGS_LIST_SQL = "select id, name from subscription_tags order by seq";

// Parameters: id, name, name key.
export const SUBSCRIPTION_TAG_INSERT_SQL = "insert into subscription_tags (id, name, name_key) values ($1, $2, $3) returning id, name";

// Parameters: id, name, name key.
export const SUBSCRIPTION_TAG_UPDATE_SQL = "update subscription_tags set name = $2, name_key = $3 where id = $1 returning id, name";

// Parameter: id.
export const SUBSCRIPTION_TAG_DELETE_SQL = "delete from subscription_tags where id = $1 returning id";
