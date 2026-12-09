import "server-only";

// The push subscription table and its statements. The app creates the table on first use; the same statements are
// in the reminders migration. Row level security has no policy on purpose.

export const REMINDER_SCHEMA_STATEMENTS: readonly string[] = [
  "create table if not exists push_subscriptions (endpoint text primary key, p256dh text not null, auth text not null, created_at timestamptz not null default now())",
  "alter table push_subscriptions enable row level security",
];

// Parameter: endpoint.
export const REMINDER_EXISTS_SQL = "select 1 as found from push_subscriptions where endpoint = $1";

// Parameters: endpoint, p256dh, auth.
export const REMINDER_UPSERT_SQL =
  "insert into push_subscriptions (endpoint, p256dh, auth) values ($1, $2, $3) on conflict (endpoint) do update set p256dh = excluded.p256dh, auth = excluded.auth";

// Parameter: endpoint.
export const REMINDER_DELETE_SQL = "delete from push_subscriptions where endpoint = $1";
