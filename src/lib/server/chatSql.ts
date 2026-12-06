import "server-only";

// The owner's saved Ask chats and their finished turns. A turn is one jsonb value; deleting a chat removes its turns.
export const CHAT_SCHEMA_STATEMENTS: readonly string[] = [
  `create table if not exists ask_chats (
  seq bigint generated always as identity,
  id text primary key,
  title text not null,
  created_at timestamptz not null default now()
)`,
  `create table if not exists ask_chat_turns (
  seq bigint generated always as identity primary key,
  chat_id text not null references ask_chats (id) on delete cascade,
  turn jsonb not null,
  saved_at timestamptz not null default now()
)`,
  "create index if not exists ask_chat_turns_chat_id on ask_chat_turns (chat_id)",
  "alter table ask_chats enable row level security",
  "alter table ask_chat_turns enable row level security",
];

export const CHAT_LIST_SQL = "select id, title from ask_chats order by created_at desc, seq desc";

// Parameter: the chat id.
export const CHAT_READ_ONE_SQL = "select id, title from ask_chats where id = $1";

// Parameter: the chat id. Oldest first.
export const CHAT_TURNS_SQL = "select turn from ask_chat_turns where chat_id = $1 order by seq";

// Parameters: the chat id, its title, the first turn as JSON text.
export const CHAT_CREATE_SQL =
  "with chat as (insert into ask_chats (id, title) values ($1, $2) returning id) insert into ask_chat_turns (chat_id, turn) select id, $3::text::jsonb from chat returning chat_id";

// Parameters: the chat id, the turn as JSON text. Zero rows when the chat does not exist.
export const CHAT_APPEND_SQL =
  "insert into ask_chat_turns (chat_id, turn) select id, $2::text::jsonb from ask_chats where id = $1 returning chat_id";

// Parameter: the chat id. Its turns go with it.
export const CHAT_DELETE_SQL = "delete from ask_chats where id = $1 returning id";
