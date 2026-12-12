-- The owner's subscriptions (admin panel only, never published).
-- Safe to run twice. Inserts nothing.
create table if not exists subscriptions (seq bigint generated always as identity, id text primary key, name text not null, price_cents bigint not null check (price_cents >= 0 and price_cents <= 100000000), currency text not null check (currency in ('SGD','USD','EUR','GBP','MYR','AUD','JPY')), period text not null check (period in ('monthly','yearly')), renewal_day smallint not null check (renewal_day between 1 and 31), renewal_month smallint check (renewal_month between 1 and 12), created_at timestamptz not null default now(), check ((period = 'monthly' and renewal_month is null) or (period = 'yearly' and renewal_month is not null)));

alter table subscriptions enable row level security;
