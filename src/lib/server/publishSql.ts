import "server-only";
import { LIST_TABLES, type ListTable } from "@/lib/server/listSql";

export const PUBLISH_STATE_ID: string = "site";

export const PUBLISH_SCHEMA_STATEMENTS: readonly string[] = [
  "create table if not exists publish_state (id text primary key, last_published_at timestamptz not null)",
  "alter table publish_state enable row level security",
];

export const READ_PUBLISH_TIME_SQL: string = "select last_published_at from publish_state where id = $1";

export const WRITE_PUBLISH_TIME_SQL: string =
  "insert into publish_state (id, last_published_at) values ($1, now()) on conflict (id) do update set last_published_at = now()";

// The last Publish is read inside the statement, so no timestamp passes through JavaScript.
const CHANGED_CONDITION = `updated_at > coalesce((select last_published_at from publish_state where id = '${PUBLISH_STATE_ID}'), '-infinity'::timestamptz)`;

export function listChangedSql(table: ListTable): string {
  if (!LIST_TABLES.includes(table)) throw new Error("Unknown list table.");
  return `select id, position, data from ${table} where ${CHANGED_CONDITION} order by position, seq`;
}

export const POST_CHANGED_SQL: string = `select slug, status, data from blog_posts where ${CHANGED_CONDITION} order by slug`;

export const PROFILE_CHANGED_SQL: string = `select id from profile where id = $1 and ${CHANGED_CONDITION}`;
