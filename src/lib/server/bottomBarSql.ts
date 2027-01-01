import "server-only";

// The owner's phone bottom bar choice: one private row. The same two statements are in the migration.

export const BOTTOM_BAR_SCHEMA_STATEMENTS: readonly string[] = [
  "create table if not exists admin_bottom_bar (id smallint primary key check (id = 1), sections text[] not null check (cardinality(sections) between 1 and 4), updated_at timestamptz not null default now())",
  "alter table admin_bottom_bar enable row level security",
];

export const BOTTOM_BAR_READ_SQL = "select sections from admin_bottom_bar where id = 1";

export const BOTTOM_BAR_REPLACE_SQL =
  "insert into admin_bottom_bar (id, sections) values (1, $1::text[]) on conflict (id) do update set sections = excluded.sections, updated_at = now() returning sections";
