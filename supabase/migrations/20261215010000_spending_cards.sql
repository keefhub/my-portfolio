-- The owner's spending cards: private, read and written only by the admin panel, never published.
-- Safe to run twice. Inserts nothing.

create table if not exists spending_cards (seq bigint generated always as identity, id uuid primary key, name text not null, name_key text not null, currency text not null check (currency in ('SGD','USD','EUR','GBP','MYR','AUD','JPY')), created_at timestamptz not null default now());
create unique index if not exists spending_cards_name_key on spending_cards (name_key);
alter table spending_cards enable row level security;
