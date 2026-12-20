import "server-only";
import { LIST_TABLES, type ListTable } from "@/lib/server/listSql";

export type HistoryKind = ListTable | "blog_posts" | "profile" | "study_notes";

export const HISTORY_LIMIT: number = 20;

export const HISTORY_SCHEMA_STATEMENTS: readonly string[] = [
  `create table if not exists entry_versions (seq bigint generated always as identity primary key, kind text not null, item_id text not null, status text, data jsonb not null, saved_at timestamptz not null default now())`,
  `create index if not exists entry_versions_item on entry_versions (kind, item_id, seq desc)`,
  `alter table entry_versions enable row level security`,
];

function known(table: ListTable): ListTable {
  if (!LIST_TABLES.includes(table)) throw new Error("Unknown list table.");
  return table;
}

const KEEP = HISTORY_LIMIT - 1;

export const PROFILE_HISTORY_ITEM: string = "profile";

export const PROFILE_WRITE_VERSIONED_SQL: string = `with before as (select data from profile where id = $1),
written as (insert into profile (id, data, updated_at) values ($1, $2::text::jsonb, now())
  on conflict (id) do update set data = excluded.data, updated_at = now() returning id, data),
latest as (select data from entry_versions where kind = 'profile' and item_id = 'profile' order by seq desc limit 1),
compared as (select data from latest union all select data from before where not exists (select 1 from latest)),
added as (insert into entry_versions (kind, item_id, status, data)
  select 'profile', 'profile', null, w.data from written w
  where not exists (select 1 from compared c where not (c.data is distinct from w.data)) returning seq),
pruned as (delete from entry_versions where kind = 'profile' and item_id = 'profile'
  and exists (select 1 from added)
  and seq not in (select seq from entry_versions where kind = 'profile' and item_id = 'profile' order by seq desc limit ${KEEP})
  returning seq)
select id from written`;

export function listInsertVersionedSql(table: ListTable): string {
  known(table);
  return `with inserted as (insert into ${table} (id, position, data) values ($1, $2, $3::text::jsonb) returning id, data), added as (insert into entry_versions (kind, item_id, status, data) select '${table}', i.id, null, i.data from inserted i returning seq) select id from inserted`;
}

export function listUpdateVersionedSql(table: ListTable): string {
  known(table);
  return `with before as (select null::text as status, data from ${table} where id = $1), updated as (update ${table} set data = $2::text::jsonb, updated_at = now() where id = $1 returning id, data), latest as (select status, data from entry_versions where kind = '${table}' and item_id = $1 order by seq desc limit 1), compared as (select status, data from latest union all select status, data from before where not exists (select 1 from latest)), added as (insert into entry_versions (kind, item_id, status, data) select '${table}', u.id, null, u.data from updated u where not exists (select 1 from compared c where c.status is null and not (c.data is distinct from u.data)) returning seq), pruned as (delete from entry_versions where kind = '${table}' and item_id = $1 and exists (select 1 from added) and seq not in (select seq from entry_versions where kind = '${table}' and item_id = $1 order by seq desc limit ${KEEP}) returning seq) select id from updated`;
}

export function listDeleteVersionedSql(table: ListTable): string {
  known(table);
  return `with deleted as (delete from ${table} where id = $1 returning id), dropped as (delete from entry_versions where kind = '${table}' and item_id = $1 and exists (select 1 from deleted) returning seq) select id from deleted`;
}

export const POST_INSERT_VERSIONED_SQL = `with inserted as (insert into blog_posts (slug, status, data) values ($1, $2, $3::text::jsonb) on conflict (slug) do nothing returning slug, data), added as (insert into entry_versions (kind, item_id, status, data) select 'blog_posts', i.slug, $2::text, i.data from inserted i returning seq) select slug from inserted`;

export const POST_UPDATE_VERSIONED_SQL = `with before as (select status, data from blog_posts where slug = $1), updated as (update blog_posts set status = $2, data = $3::text::jsonb, updated_at = now() where slug = $1 returning slug, status, data), latest as (select status, data from entry_versions where kind = 'blog_posts' and item_id = $1 order by seq desc limit 1), compared as (select status, data from latest union all select status, data from before where not exists (select 1 from latest)), added as (insert into entry_versions (kind, item_id, status, data) select 'blog_posts', u.slug, u.status, u.data from updated u where not exists (select 1 from compared c where not (c.status is distinct from u.status or c.data is distinct from u.data)) returning seq), pruned as (delete from entry_versions where kind = 'blog_posts' and item_id = $1 and exists (select 1 from added) and seq not in (select seq from entry_versions where kind = 'blog_posts' and item_id = $1 order by seq desc limit ${KEEP}) returning seq) select slug from updated`;

export const POST_DELETE_VERSIONED_SQL = `with deleted as (delete from blog_posts where slug = $1 returning slug), dropped as (delete from entry_versions where kind = 'blog_posts' and item_id = $1 and exists (select 1 from deleted) returning seq) select slug from deleted`;

export const NOTE_INSERT_VERSIONED_SQL = `with inserted as (insert into study_notes (id, title, course, body, parent_id) values ($1, $2, coalesce((select p.course from study_notes p where p.id = $5), $3), $4, $5) returning id, title, course, body), added as (insert into entry_versions (kind, item_id, status, data) select 'study_notes', i.id, null, jsonb_build_object('title', i.title, 'course', i.course, 'text', i.body) from inserted i returning seq) select id from inserted`;

// $5 says whether the save carries a placement and $6 is its target (null: a main topic). With a placement the course
// comes from the new main topic (or the note's own); a placement that leaves title and text as stored adds no version
// (the course following the main topic is never a version by itself). A main topic's course is copied to its sub topics
// in the same statement, without a version and without `saved_at`.
export const NOTE_UPDATE_VERSIONED_SQL = `with before as (select jsonb_build_object('title', title, 'course', course, 'text', body) as data, title as old_title, body as old_body from study_notes where id = $1), updated as (update study_notes set title = $2, course = case when $5::boolean then coalesce((select p.course from study_notes p where p.id = $6::text), (select o.course from study_notes o where o.id = $1)) else coalesce((select p.course from study_notes p where p.id = (select s.parent_id from study_notes s where s.id = $1)), $3) end, body = $4, parent_id = case when $5::boolean then $6::text else parent_id end, saved_at = now() where id = $1 returning id, title, course, body), followed as (update study_notes f set course = u.course from updated u where f.parent_id = u.id and f.course is distinct from u.course returning f.id), latest as (select data from entry_versions where kind = 'study_notes' and item_id = $1 order by seq desc limit 1), compared as (select data from latest union all select data from before where not exists (select 1 from latest)), added as (insert into entry_versions (kind, item_id, status, data) select 'study_notes', u.id, null, jsonb_build_object('title', u.title, 'course', u.course, 'text', u.body) from updated u where not exists (select 1 from compared c where not (c.data is distinct from jsonb_build_object('title', u.title, 'course', u.course, 'text', u.body))) and not ($5::boolean and exists (select 1 from before b where b.old_title = u.title and b.old_body = u.body)) returning seq), pruned as (delete from entry_versions where kind = 'study_notes' and item_id = $1 and exists (select 1 from added) and seq not in (select seq from entry_versions where kind = 'study_notes' and item_id = $1 order by seq desc limit ${KEEP}) returning seq) select id from updated`;

export const NOTE_DELETE_VERSIONED_SQL = `with deleted as (delete from study_notes where id = $1 or parent_id = $1 returning id), dropped as (delete from entry_versions where kind = 'study_notes' and item_id in (select id from deleted) returning seq) select id from deleted`;

export const READ_VERSIONS_SQL = `select seq::text as id, saved_at, status, data from entry_versions where kind = $1 and item_id = $2 order by seq desc`;
