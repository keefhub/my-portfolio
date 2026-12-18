-- The owner's repayments (money paid back toward a card or Cash): private, read and written only by the admin panel,
-- never published. Safe to run twice. Inserts nothing.

create table if not exists spending_offsets (seq bigint generated always as identity, id uuid primary key, card_id uuid references spending_cards (id) on delete cascade, note text not null, month text not null check (month ~ '^(20[0-9][0-9]|2100)-(0[1-9]|1[0-2])$'), amount_cents bigint not null check (amount_cents > 0 and amount_cents <= 100000000000), created_at timestamptz not null default now());
create index if not exists spending_offsets_card_id on spending_offsets (card_id);
alter table spending_offsets enable row level security;
