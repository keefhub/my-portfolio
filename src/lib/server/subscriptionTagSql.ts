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

// The link table: one tag at most per subscription (the primary key). Same statements as
// supabase/migrations/20261213020000_subscription_tag_links.sql.
export const SUBSCRIPTION_TAG_LINK_SCHEMA_STATEMENTS: readonly string[] = [
  "create table if not exists subscription_tag_links (subscription_id text primary key references subscriptions (id) on delete cascade, tag_id text not null references subscription_tags (id) on delete cascade, created_at timestamptz not null default now())",
  "create index if not exists subscription_tag_links_tag_id on subscription_tag_links (tag_id)",
  "alter table subscription_tag_links enable row level security",
];

export const SUBSCRIPTION_TAG_LINKS_LIST_SQL =
  'select subscription_id as "subscriptionId", tag_id as "tagId" from subscription_tag_links';

// Parameters: subscription id, tag id.
export const SUBSCRIPTION_TAG_LINK_SET_SQL =
  "insert into subscription_tag_links (subscription_id, tag_id) values ($1, $2) on conflict (subscription_id) do update set tag_id = excluded.tag_id returning tag_id";

// Parameter: subscription id.
export const SUBSCRIPTION_TAG_LINK_CLEAR_SQL = "delete from subscription_tag_links where subscription_id = $1";

// Parameter: id.
export const SUBSCRIPTION_EXISTS_SQL = "select id from subscriptions where id = $1";

// Parameter: id.
export const SUBSCRIPTION_TAG_EXISTS_SQL = "select id from subscription_tags where id = $1";
