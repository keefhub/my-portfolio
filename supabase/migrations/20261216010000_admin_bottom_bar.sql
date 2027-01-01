-- The owner's phone bottom bar choice (admin panel only, never published). One row. Safe to run twice. Inserts nothing.
create table if not exists admin_bottom_bar (id smallint primary key check (id = 1), sections text[] not null check (cardinality(sections) between 1 and 4), updated_at timestamptz not null default now());
alter table admin_bottom_bar enable row level security;
