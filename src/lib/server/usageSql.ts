import "server-only";

// One row for each UTC day and kind of request, holding how many were made. No wording is stored.
export const USAGE_SCHEMA_STATEMENTS: readonly string[] = [
  "create table if not exists usage_counts (day date not null, kind text not null, uses bigint not null default 0, primary key (day, kind))",
  "alter table usage_counts enable row level security",
];

// Parameters: the UTC day as text (YYYY-MM-DD), the kind.
export const USAGE_RECORD_SQL =
  "insert into usage_counts (day, kind, uses) values ($1::date, $2, 1) on conflict (day, kind) do update set uses = usage_counts.uses + 1";

// Parameters: today as text, the first day of that month as text.
export const USAGE_READ_SQL =
  "select kind, coalesce(sum(uses) filter (where day = $1::date), 0)::text as today, coalesce(sum(uses), 0)::text as month from usage_counts where day >= $2::date and day <= $1::date group by kind";
