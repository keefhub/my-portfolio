-- The owner's monthly income (admin panel only, never published). One row. Safe to run twice. Inserts nothing.
create table if not exists subscription_income (id smallint primary key check (id = 1), amount_cents bigint not null check (amount_cents >= 0 and amount_cents <= 100000000000), currency text not null check (currency in ('SGD', 'USD', 'EUR', 'GBP', 'MYR', 'AUD', 'JPY')), updated_at timestamptz not null default now());
alter table subscription_income enable row level security;
