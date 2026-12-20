alter table study_notes add column if not exists parent_id text references study_notes(id);
create index if not exists study_notes_parent_idx on study_notes (parent_id);
