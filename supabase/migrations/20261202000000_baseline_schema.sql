-- Baseline schema.
--
-- Everything the app has so far created on first use (src/lib/server/*Sql.ts), written down once so
-- every environment gets it from the pipeline instead of from whoever happened to visit first.
-- Each statement is idempotent: an environment that already has these tables records this
-- migration as applied and changes nothing.
--
-- Row level security is enabled and no policy is defined on purpose: only the server's own
-- connection (POSTGRES_URL) reads and writes these tables; the browser never reaches them.

-- Profile (one record).
create table if not exists profile (
  id text primary key,
  data jsonb not null,
  updated_at timestamptz not null default now()
);
alter table profile enable row level security;

-- Image library (the files themselves live in Supabase Storage).
create table if not exists images (
  seq bigint generated always as identity,
  id text primary key,
  name text not null,
  content_type text not null,
  size integer not null,
  created_at timestamptz not null default now()
);
alter table images enable row level security;

-- Ordered lists: experience, projects, certifications, tech_categories.
create table if not exists experience (
  seq bigint generated always as identity,
  id text primary key,
  position integer not null,
  data jsonb not null,
  updated_at timestamptz not null default now()
);
alter table experience enable row level security;

create table if not exists projects (
  seq bigint generated always as identity,
  id text primary key,
  position integer not null,
  data jsonb not null,
  updated_at timestamptz not null default now()
);
alter table projects enable row level security;

create table if not exists certifications (
  seq bigint generated always as identity,
  id text primary key,
  position integer not null,
  data jsonb not null,
  updated_at timestamptz not null default now()
);
alter table certifications enable row level security;

create table if not exists tech_categories (
  seq bigint generated always as identity,
  id text primary key,
  position integer not null,
  data jsonb not null,
  updated_at timestamptz not null default now()
);
alter table tech_categories enable row level security;

-- Blog posts, keyed by slug; a draft is never public.
create table if not exists blog_posts (
  slug text primary key,
  status text not null check (status in ('draft', 'published')),
  data jsonb not null,
  updated_at timestamptz not null default now()
);
alter table blog_posts enable row level security;

-- Time of the last successful Publish.
create table if not exists publish_state (
  id text primary key,
  last_published_at timestamptz not null
);
alter table publish_state enable row level security;

-- The last 20 saves of each entry, post and the profile.
create table if not exists entry_versions (
  seq bigint generated always as identity primary key,
  kind text not null,
  item_id text not null,
  status text,
  data jsonb not null,
  saved_at timestamptz not null default now()
);
create index if not exists entry_versions_item on entry_versions (kind, item_id, seq desc);
alter table entry_versions enable row level security;
