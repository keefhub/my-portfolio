-- The owner's subscription payers: private, read and written only by the admin panel, never published.
-- Safe to run twice. Inserts nothing.

create table if not exists subscription_payments (subscription_id text primary key references subscriptions (id) on delete cascade, card_id uuid references spending_cards (id) on delete cascade, updated_at timestamptz not null default now());
create index if not exists subscription_payments_card_id on subscription_payments (card_id);
alter table subscription_payments enable row level security;
