import "server-only";

// The owner's monthly income: one private row. The same two statements are in the migration.

export const SUBSCRIPTION_INCOME_SCHEMA_STATEMENTS: readonly string[] = [
  "create table if not exists subscription_income (id smallint primary key check (id = 1), amount_cents bigint not null check (amount_cents >= 0 and amount_cents <= 100000000000), currency text not null check (currency in ('SGD', 'USD', 'EUR', 'GBP', 'MYR', 'AUD', 'JPY')), updated_at timestamptz not null default now())",
  "alter table subscription_income enable row level security",
];

export const SUBSCRIPTION_INCOME_READ_SQL = 'select amount_cents as "amountCents", currency from subscription_income where id = 1';

export const SUBSCRIPTION_INCOME_REPLACE_SQL =
  'insert into subscription_income (id, amount_cents, currency) values (1, $1, $2) on conflict (id) do update set amount_cents = excluded.amount_cents, currency = excluded.currency, updated_at = now() returning amount_cents as "amountCents", currency';
