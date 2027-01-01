-- Task points: the points estimate of a task on the Tasks board, a whole number from 0 to 999, or null for no estimate.
-- The app also adds this column on first use (src/lib/server/taskSql.ts), so the statement is safe to run twice.
-- This file inserts and rewrites nothing: every task from before keeps no estimate.

alter table tasks add column if not exists points integer check (points is null or (points >= 0 and points <= 999));
