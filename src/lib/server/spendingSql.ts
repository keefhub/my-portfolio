import "server-only";

// The spending cards' table and statements. The app creates the table on first use; the same statements are in
// supabase/migrations/20261215010000_spending_cards.sql. Row level security has no policy on purpose.

export const SPENDING_SCHEMA_STATEMENTS: readonly string[] = [
  "create table if not exists spending_cards (seq bigint generated always as identity, id uuid primary key, name text not null, name_key text not null, currency text not null check (currency in ('SGD','USD','EUR','GBP','MYR','AUD','JPY')), created_at timestamptz not null default now())",
  "create unique index if not exists spending_cards_name_key on spending_cards (name_key)",
  "alter table spending_cards enable row level security",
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
