-- The owner's subscription tag links (admin panel only, never published): one tag at most per subscription.
-- Safe to run twice. Inserts nothing.
create table if not exists subscription_tag_links (subscription_id text primary key references subscriptions (id) on delete cascade, tag_id text not null references subscription_tags (id) on delete cascade, created_at timestamptz not null default now());
create index if not exists subscription_tag_links_tag_id on subscription_tag_links (tag_id);
alter table subscription_tag_links enable row level security;
