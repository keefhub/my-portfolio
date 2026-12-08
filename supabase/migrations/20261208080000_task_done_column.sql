-- Done column: the finish date of a task on the Tasks board (a Singapore day), the board's done column and the flag that the starting default was settled.
-- The app also adds these columns on first use (src/lib/server/taskSql.ts), so the statements are safe to run twice.
-- This file inserts and rewrites nothing: every task from before keeps no finish date, and the starting default for an older board
-- is applied by the app on the first read of the done column, with the shared Singapore-day helper.

alter table tasks add column if not exists finished_on date;
alter table task_board add column if not exists done_column_id text references task_columns (id) on delete set null;
alter table task_board add column if not exists done_decided boolean not null default false;
