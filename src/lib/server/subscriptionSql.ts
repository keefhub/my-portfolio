import "server-only";

// The subscriptions table: its first-use statements and the list and insert text.

export const SUBSCRIPTION_SCHEMA_STATEMENTS: readonly string[] = [
  "create table if not exists subscriptions (seq bigint generated always as identity, id text primary key, name text not null, price_cents bigint not null check (price_cents >= 0 and price_cents <= 100000000), currency text not null check (currency in ('SGD','USD','EUR','GBP','MYR','AUD','JPY')), period text not null check (period in ('monthly','yearly')), renewal_day smallint not null check (renewal_day between 1 and 31), renewal_month smallint check (renewal_month between 1 and 12), created_at timestamptz not null default now(), check ((period = 'monthly' and renewal_month is null) or (period = 'yearly' and renewal_month is not null)))",
  "alter table subscriptions enable row level security",
];

const COLUMNS =
  'id, name, price_cents::integer as "priceCents", currency, period, renewal_day::integer as day, renewal_month::integer as month';

export const SUBSCRIPTIONS_LIST_SQL = `select ${COLUMNS} from subscriptions order by seq`;

export const SUBSCRIPTIONS_INSERT_SQL = `insert into subscriptions (id, name, price_cents, currency, period, renewal_day, renewal_month) values ($1, $2, $3::integer, $4, $5, $6::integer, $7::integer) returning ${COLUMNS}`;

export const SUBSCRIPTIONS_UPDATE_SQL = `update subscriptions set name = $2, price_cents = $3::integer, currency = $4, period = $5, renewal_day = $6::integer, renewal_month = $7::integer where id = $1 returning ${COLUMNS}`;

export const SUBSCRIPTIONS_DELETE_SQL = "delete from subscriptions where id = $1 returning id";
