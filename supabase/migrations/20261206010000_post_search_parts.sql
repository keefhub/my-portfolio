-- Post search parts: each blog post, published or draft, is cut along its headings and every part keeps its numbers (a 1024-number vector).
-- A part counts only while post_hash equals the fingerprint of the post's current title and text; an edited or removed post's parts are hidden by that rule.
-- The app also creates this table on first use (src/lib/server/noteSearchSql.ts), so every statement is safe to run twice.
-- No foreign key to blog_posts on purpose: a post save or delete never waits on, or fails because of, this table; the app removes the parts of a removed post at the next question.
-- Row level security has no policy on purpose: only the server's own connection reads the table.
-- No index is built on the numbers: the database's index limit is below the part size, and a search reads them in order.

create extension if not exists vector;

create table if not exists post_search_parts (post_slug text not null, ordinal integer not null, heading_path text not null, content text not null, post_hash text not null, model text not null, dimensions integer not null, embedding vector(1024) not null, created_at timestamptz not null default now(), primary key (post_slug, ordinal));

alter table post_search_parts enable row level security;
