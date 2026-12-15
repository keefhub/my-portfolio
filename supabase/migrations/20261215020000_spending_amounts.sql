-- The owner's monthly spending amounts: private, read and written only by the admin panel, never published.
-- Safe to run twice. Inserts nothing.

create table if not exists spending_amounts (id bigint generated always as identity primary key, card_id uuid references spending_cards (id) on delete cascade, month text not null check (month ~ '^(20[0-9][0-9]|2100)-(0[1-9]|1[0-2])$'), amount_cents bigint not null check (amount_cents >= 0 and amount_cents <= 100000000000), updated_at timestamptz not null default now(), constraint spending_amounts_card_month unique nulls not distinct (card_id, month));
alter table spending_amounts enable row level security;
