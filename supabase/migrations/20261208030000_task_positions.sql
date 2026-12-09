-- Task places: the place of a task on the Tasks board, one number for the whole board (the column is a filter of it).
-- The app also adds this column on first use (src/lib/server/taskSql.ts), so the statement is safe to run twice.
-- This file inserts and rewrites nothing: a task with no place keeps its creation order through seq (the board order is coalesce(position, seq), seq).

alter table tasks add column if not exists position bigint;
