-- The owner's subscription tags (admin panel only, never published).
-- Safe to run twice. Inserts nothing.
create table if not exists subscription_tags (seq bigint generated always as identity, id text primary key, name text not null, name_key text not null, created_at timestamptz not null default now());
create unique index if not exists subscription_tags_name_key on subscription_tags (name_key);
alter table subscription_tags enable row level security;
