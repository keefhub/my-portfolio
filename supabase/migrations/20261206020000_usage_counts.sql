-- Usage counts: one row for each UTC day and kind of request (a question, a study request), holding how many were made.
-- No question or answer wording is stored: only the day, the kind and a count.
-- The app also creates this table on first use (src/lib/server/usageSql.ts), so every statement is safe to run twice.
-- No foreign key on purpose: a count never depends on a note or post, so editing or removing one never lowers a count.
-- Row level security has no policy on purpose: only the server's own connection reads the table.

create table if not exists usage_counts (day date not null, kind text not null, uses bigint not null default 0, primary key (day, kind));

alter table usage_counts enable row level security;
