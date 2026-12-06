-- Ask chats: the owner's saved Ask conversations, one row per chat and one row per finished turn.
-- Only finished turns (answered or not covered) are stored; a chat is kept until the owner deletes it.
-- The app also creates these tables on first use (src/lib/server/chatSql.ts), so every statement is safe to run twice.
-- A turn references its chat on delete cascade, so deleting a chat removes its turns.
-- Row level security has no policy on purpose: only the server's own connection reads the tables.

create table if not exists ask_chats (
  seq bigint generated always as identity,
  id text primary key,
  title text not null,
  created_at timestamptz not null default now()
);
create table if not exists ask_chat_turns (
  seq bigint generated always as identity primary key,
  chat_id text not null references ask_chats (id) on delete cascade,
  turn jsonb not null,
  saved_at timestamptz not null default now()
);
create index if not exists ask_chat_turns_chat_id on ask_chat_turns (chat_id);
alter table ask_chats enable row level security;
alter table ask_chat_turns enable row level security;
