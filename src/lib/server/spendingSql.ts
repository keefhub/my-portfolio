import "server-only";

// The spending cards' table and statements. The app creates the table on first use; the same statements are in
// supabase/migrations/20261215010000_spending_cards.sql. Row level security has no policy on purpose.

export const SPENDING_SCHEMA_STATEMENTS: readonly string[] = [
  "create table if not exists spending_cards (seq bigint generated always as identity, id uuid primary key, name text not null, name_key text not null, currency text not null check (currency in ('SGD','USD','EUR','GBP','MYR','AUD','JPY')), created_at timestamptz not null default now())",
  "create unique index if not exists spending_cards_name_key on spending_cards (name_key)",
  "alter table spending_cards enable row level security",
  "create table if not exists spending_amounts (id bigint generated always as identity primary key, card_id uuid references spending_cards (id) on delete cascade, month text not null check (month ~ '^(20[0-9][0-9]|2100)-(0[1-9]|1[0-2])$'), amount_cents bigint not null check (amount_cents >= 0 and amount_cents <= 100000000000), updated_at timestamptz not null default now(), constraint spending_amounts_card_month unique nulls not distinct (card_id, month))",
  "alter table spending_amounts enable row level security",
];

export const SPENDING_CARDS_LIST_SQL = "select id, name, currency from spending_cards order by seq";

// Parameters: id, name, name key, currency.
export const SPENDING_CARD_INSERT_SQL =
  "insert into spending_cards (id, name, name_key, currency) values ($1, $2, $3, $4) returning id, name, currency";

// Parameters: id, name, name key.
export const SPENDING_CARD_UPDATE_SQL =
  "update spending_cards set name = $2, name_key = $3 where id = $1 returning id, name, currency";

// Parameter: id.
export const SPENDING_CARD_DELETE_SQL = "delete from spending_cards where id = $1 returning id";

// Parameters: first month (YYYY-01), last month (YYYY-12).
export const SPENDING_AMOUNTS_LIST_SQL =
  "select coalesce(card_id::text, 'cash') as source, month, amount_cents::text as cents from spending_amounts where month >= $1 and month <= $2 order by month";

// Parameters: card id or null (Cash), month, cents.
export const SPENDING_AMOUNT_UPSERT_SQL =
  "insert into spending_amounts (card_id, month, amount_cents) values ($1::uuid, $2::text, $3::bigint) on conflict on constraint spending_amounts_card_month do update set amount_cents = excluded.amount_cents, updated_at = now() returning month";
