"use client";

import type { FieldErrors } from "@/lib/admin/list";
import { HISTORY_MESSAGES } from "@/lib/admin/history";
import type { NoteContent, NoteSummary } from "@/lib/admin/notes";
import { subTopicsOf, TOPIC_MESSAGES } from "@/lib/admin/noteTopics";
import NoteSubTopics from "./NoteSubTopics";
import NoteTopicChoice from "./NoteTopicChoice";
import { buttonStyle, FieldError, fieldProps, inputStyle, labelStyle } from "./formParts";
import HistoryPanel from "./HistoryPanel";
import styles from "./notes.module.css";

const LINE_BREAKS = /\r\n|\r|\n/g;

const textareaBase: React.CSSProperties = {
  ...inputStyle,
  display: "block",
  overflow: "hidden",
  resize: "none",
};

// The add / edit form of one note, with its history toggle. Presentational: every state and handler comes from NotesEditor.
export default function NoteForm(props: {
  id: string | null;
  fields: NoteContent;
  notes: NoteSummary[];
  parentId: string | null;
  isSubTopic: boolean;
  onParentChange: (parentId: string | null) => void;
  onOpenNote: (id: string) => void;
  errors: FieldErrors;
  busy: boolean;
  dirty: boolean;
  noticeLine: React.ReactNode;
  historyOpen: boolean;
  historyTick: number;
  titleRef: React.RefObject<HTMLTextAreaElement | null>;
  textRef: React.RefObject<HTMLTextAreaElement | null>;
  onChange: (name: keyof NoteContent, value: string) => void;
  onSubmit: (event: React.FormEvent<HTMLFormElement>) => void;
  onCancel: () => void;
  onToggleHistory: () => void;
  onRestore: (versionId: string) => Promise<boolean>;
}): React.JSX.Element {
  const { id, fields, notes, parentId, isSubTopic, errors, busy, dirty, noticeLine, historyOpen, historyTick, titleRef, textRef, onChange } = props;
  const holdsSubTopics = id !== null && subTopicsOf(notes, id).length > 0;
  return (
    <>
      <h3 className={styles.heading}>{id === null ? "Add note" : "Edit note"}</h3>
      {noticeLine}
      {id !== null ? (
        <>
          <div>
            <button
              type="button"
              aria-expanded={historyOpen}
              aria-controls="entry-history-panel"
              style={buttonStyle}
              disabled={busy}
              onClick={props.onToggleHistory}
            >
              {HISTORY_MESSAGES.toggle}
            </button>
          </div>
          {historyOpen ? (
            <div id="entry-history-panel" style={{ minWidth: 0 }}>
              <HistoryPanel
                section="study-notes"
                entryId={id}
                refreshKey={historyTick}
                unsaved={dirty}
                busy={busy}
                onRestore={props.onRestore}
              />
            </div>
          ) : null}
        </>
      ) : null}
      <form noValidate className={styles.form} onSubmit={props.onSubmit}>
        <div className={styles.field}>
          <label htmlFor="note-title" className={styles.label} style={labelStyle}>
            Title
          </label>
          <textarea
            id="note-title"
            ref={titleRef}
            rows={1}
            value={fields.title}
            disabled={busy}
            style={{ ...textareaBase, minHeight: 44 }}
            onChange={(event) => onChange("title", event.target.value.replace(LINE_BREAKS, " "))}
            onKeyDown={(event) => {
              if (event.key === "Enter") event.preventDefault();
            }}
            {...fieldProps("note-title-error", errors.title)}
          />
          <FieldError id="note-title-error" text={errors.title} />
        </div>
        <NoteTopicChoice
          notes={notes}
          noteId={id}
          parentId={parentId}
          disabled={busy || holdsSubTopics}
          reason={holdsSubTopics ? TOPIC_MESSAGES["has-sub-topics"](fields.title) : undefined}
          onChange={props.onParentChange}
        />
        <div className={styles.field}>
          <label htmlFor="note-course" className={styles.label} style={labelStyle}>
            Course
          </label>
          <input
            id="note-course"
            type="text"
            value={fields.course}
            disabled={busy}
            readOnly={parentId !== null}
            style={inputStyle}
            onChange={(event) => onChange("course", event.target.value)}
            {...fieldProps("note-course-error", errors.course)}
          />
          <FieldError id="note-course-error" text={errors.course} />
        </div>
        <div className={styles.field}>
          <label htmlFor="note-text" className={styles.label} style={labelStyle}>
            Text
          </label>
          <textarea
            id="note-text"
            ref={textRef}
            value={fields.text}
            disabled={busy}
            style={{ ...textareaBase, minHeight: "12lh" }}
            onChange={(event) => onChange("text", event.target.value)}
            {...fieldProps("note-text-error", errors.text)}
          />
          <FieldError id="note-text-error" text={errors.text} />
        </div>
        {id !== null && !isSubTopic ? (
          <NoteSubTopics notes={notes} noteId={id} busy={busy} onOpen={props.onOpenNote} />
        ) : null}
        <div className={styles.formButtons}>
          <button type="submit" style={buttonStyle} disabled={busy}>
            Save
          </button>
          <button type="button" style={buttonStyle} disabled={busy} onClick={props.onCancel}>
            Cancel
          </button>
        </div>
      </form>
    </>
  );
}
