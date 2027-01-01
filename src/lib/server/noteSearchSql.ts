import "server-only";
import { TASK_HASH_SQL } from "@/lib/server/taskSearchSql";

export const NOTE_SEARCH_SCHEMA_STATEMENTS: readonly string[] = [
  "create extension if not exists vector",
  "create table if not exists study_note_parts (note_id text not null references study_notes(id) on delete cascade, ordinal integer not null, heading_path text not null, content text not null, note_hash text not null, model text not null, dimensions integer not null, embedding vector(1024) not null, created_at timestamptz not null default now(), primary key (note_id, ordinal))",
  "alter table study_note_parts enable row level security",
];

// proved at level 4 (impact.md): $1 vector text, $2 question, $3 model, $4 size, $5 cosine threshold, $6 limit, $7 the ids of the notes to read as the text of a JSON array (null for every note; notes only), $8 true to include posts
export const NOTE_MATCHES_SQL = `with q as (select $1::text::vector as v, replace(plainto_tsquery('english', $2)::text, ' & ', ' | ')::tsquery as t),
cand as (select 'n'::text as kind, p.note_id as ref, p.ordinal, p.heading_path, p.content, n.title, n.course, ''::text as status,
  1 - (p.embedding <=> q.v) as sim,
  ts_rank_cd(to_tsvector('english', p.heading_path || ' ' || p.content), q.t) as fts
  from study_note_parts p join study_notes n on n.id = p.note_id cross join q
  where p.model = $3 and p.dimensions = $4
    and ($7::text is null or n.id in (select jsonb_array_elements_text($7::text::jsonb)))
    and p.note_hash = encode(sha256(convert_to(n.title || E'\\n' || n.body, 'UTF8')), 'hex')
  union all
  select 'p'::text, p.post_slug, p.ordinal, p.heading_path, p.content, coalesce(b.data->>'title', ''), ''::text, b.status,
  1 - (p.embedding <=> q.v),
  ts_rank_cd(to_tsvector('english', p.heading_path || ' ' || p.content), q.t)
  from post_search_parts p join blog_posts b on b.slug = p.post_slug cross join q
  where $8::boolean and p.model = $3 and p.dimensions = $4
    and p.post_hash = encode(sha256(convert_to(coalesce(b.data->>'title', '') || E'\\n' || coalesce(b.data->>'body', ''), 'UTF8')), 'hex')),
ranked as (select *, row_number() over (order by sim desc, kind, ref, ordinal) as sim_rank,
  case when fts > 0 then row_number() over (partition by (fts > 0) order by fts desc, kind, ref, ordinal) end as fts_rank from cand)
select kind, ref as id, title, course, status, ordinal, heading_path, content, sim, fts,
  1.0 / (60 + sim_rank) + coalesce(1.0 / (60 + fts_rank), 0) as score
from ranked where fts > 0 or sim >= $5 order by score desc, kind, ref, ordinal limit $6`;

// $9 true to include tasks; otherwise as NOTE_MATCHES_SQL
export const NOTE_TASK_MATCHES_SQL = `with q as (select $1::text::vector as v, replace(plainto_tsquery('english', $2)::text, ' & ', ' | ')::tsquery as t),
cand as (select 'n'::text as kind, p.note_id as ref, p.ordinal, p.heading_path, p.content, n.title, n.course, ''::text as status,
  1 - (p.embedding <=> q.v) as sim,
  ts_rank_cd(to_tsvector('english', p.heading_path || ' ' || p.content), q.t) as fts
  from study_note_parts p join study_notes n on n.id = p.note_id cross join q
  where p.model = $3 and p.dimensions = $4
    and ($7::text is null or n.id in (select jsonb_array_elements_text($7::text::jsonb)))
    and p.note_hash = encode(sha256(convert_to(n.title || E'\\n' || n.body, 'UTF8')), 'hex')
  union all
  select 'p'::text, p.post_slug, p.ordinal, p.heading_path, p.content, coalesce(b.data->>'title', ''), ''::text, b.status,
  1 - (p.embedding <=> q.v),
  ts_rank_cd(to_tsvector('english', p.heading_path || ' ' || p.content), q.t)
  from post_search_parts p join blog_posts b on b.slug = p.post_slug cross join q
  where $8::boolean and p.model = $3 and p.dimensions = $4
    and p.post_hash = encode(sha256(convert_to(coalesce(b.data->>'title', '') || E'\\n' || coalesce(b.data->>'body', ''), 'UTF8')), 'hex')
  union all
  select 't'::text, p.task_id, p.ordinal, p.heading_path, p.content, t.title, ''::text, ''::text,
  1 - (p.embedding <=> q.v),
  ts_rank_cd(to_tsvector('english', p.heading_path || ' ' || p.content), q.t)
  from task_search_parts p join tasks t on t.id = p.task_id cross join q
  where $9::boolean and p.model = $3 and p.dimensions = $4
    and p.task_hash = ${TASK_HASH_SQL}),
ranked as (select *, row_number() over (order by sim desc, kind, ref, ordinal) as sim_rank,
  case when fts > 0 then row_number() over (partition by (fts > 0) order by fts desc, kind, ref, ordinal) end as fts_rank from cand)
select kind, ref as id, title, course, status, ordinal, heading_path, content, sim, fts,
  1.0 / (60 + sim_rank) + coalesce(1.0 / (60 + fts_rank), 0) as score
from ranked where fts > 0 or sim >= $5 order by score desc, kind, ref, ordinal limit $6`;

// proved on PostgreSQL 16 + pgvector 0.6.0 (impact.md Safety facts)
export const NOTE_SEARCH_STATES_SQL = `select n.id, exists (select 1 from study_note_parts p where p.note_id = n.id and p.model = $1 and p.dimensions = $2 and p.note_hash = encode(sha256(convert_to(n.title || E'\\n' || n.body, 'UTF8')), 'hex')) as searchable from study_notes n order by n.saved_at desc, n.seq desc`;
export const NOTE_PARTS_GUARD_SQL = `select 1 from study_notes where id = $1 and title = $2 and body = $3 for update`;
export const NOTE_PARTS_DELETE_SQL = `delete from study_note_parts where note_id = $1`;
export const NOTE_PARTS_INSERT_SQL = `insert into study_note_parts (note_id, ordinal, heading_path, content, note_hash, model, dimensions, embedding) select $1, t.ordinal, t."headingPath", t.content, $2, $3, $4, t.embedding::text::vector from jsonb_to_recordset($5::text::jsonb) as t(ordinal int, "headingPath" text, content text, embedding jsonb)`;

export const POST_SEARCH_SCHEMA_STATEMENTS: readonly string[] = [
  "create table if not exists post_search_parts (post_slug text not null, ordinal integer not null, heading_path text not null, content text not null, post_hash text not null, model text not null, dimensions integer not null, embedding vector(1024) not null, created_at timestamptz not null default now(), primary key (post_slug, ordinal))",
  "alter table post_search_parts enable row level security",
];

// $1 model name, $2 size
export const POST_SEARCH_STATES_SQL = `select b.slug, exists (select 1 from post_search_parts p where p.post_slug = b.slug and p.model = $1 and p.dimensions = $2 and p.post_hash = encode(sha256(convert_to(coalesce(b.data->>'title', '') || E'\\n' || coalesce(b.data->>'body', ''), 'UTF8')), 'hex')) as searchable from blog_posts b order by b.slug`;
export const POST_PARTS_ORPHANS_SQL = `delete from post_search_parts where post_slug not in (select slug from blog_posts)`;
export const POST_PARTS_DELETE_SQL = `delete from post_search_parts where post_slug = $1`;
export const POST_PARTS_INSERT_SQL = `insert into post_search_parts (post_slug, ordinal, heading_path, content, post_hash, model, dimensions, embedding) select $1, t.ordinal, t."headingPath", t.content, $2, $3, $4, t.embedding::text::vector from jsonb_to_recordset($5::text::jsonb) as t(ordinal int, "headingPath" text, content text, embedding jsonb) on conflict (post_slug, ordinal) do update set heading_path = excluded.heading_path, content = excluded.content, post_hash = excluded.post_hash, model = excluded.model, dimensions = excluded.dimensions, embedding = excluded.embedding`;
