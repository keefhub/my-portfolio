-- Push subscriptions: the browsers where the owner turned on task reminders (the push address, its public key and its secret, one row for each browser).
-- The app also creates this table on first use (src/lib/server/reminderSql.ts), so the statements are safe to run twice.
-- This table holds browser endpoints and keys, so row level security is switched on and it is never published and on no public page.
-- This file inserts and rewrites nothing: no browser is subscribed until the owner turns reminders on.

create table if not exists push_subscriptions (
  endpoint text primary key,
  p256dh text not null,
  auth text not null,
  created_at timestamptz not null default now()
);
alter table push_subscriptions enable row level security;
