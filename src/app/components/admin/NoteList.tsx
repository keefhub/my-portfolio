"use client";

import { deleteQuestion, LIST_MESSAGES } from "@/lib/admin/list";
import { groupNotes, NOTE_MESSAGES, type NoteSummary } from "@/lib/admin/notes";
import { SEARCH_MESSAGES, summaryText } from "@/lib/admin/noteSearch";
import { buttonStyle, statusStyle } from "./formParts";
import styles from "./notes.module.css";

export type SearchState = "searchable" | "not" | "pending";
export type SearchMap = Record<string, SearchState>;

const SEARCH_WORDS: Record<SearchState, string> = {
  searchable: SEARCH_MESSAGES.searchable,
  not: SEARCH_MESSAGES.notYet,
  pending: SEARCH_MESSAGES.settingUp,
};

const titleButtonStyle: React.CSSProperties = { ...buttonStyle, padding: "10px 12px", textAlign: "left" };
const deleteButtonStyle: React.CSSProperties = { ...buttonStyle, color: "var(--foreground-soft)" };

// The notes list, grouped by course. Presentational: every state and handler comes from NotesEditor.
export default function NoteList(props: {
  notes: NoteSummary[];
  searchStates: SearchMap;
  busy: boolean;
  confirmId: string | null;
  noticeLine: React.ReactNode;
  groupPrefix: string;
  onAdd: () => void;
  onRebuild: () => void;
  onOpen: (id: string) => void;
  onAskDelete: (id: string) => void;
  onConfirmDelete: (id: string) => void;
  onCancelDelete: () => void;
}): React.JSX.Element {
  const { notes, searchStates, busy, confirmId, noticeLine, groupPrefix } = props;
  const groups = groupNotes(notes);
  const searchableCount = notes.filter((note) => searchStates[note.id] === "searchable").length;
  return (
    <>
      <h3 className={styles.heading}>Notes</h3>
      <div className={styles.toolbar}>
        <button type="button" style={buttonStyle} disabled={busy} onClick={props.onAdd}>
          Add note
        </button>
        {notes.length > 0 ? (
          <button type="button" className={styles.rebuildButton} style={buttonStyle} disabled={busy} onClick={props.onRebuild}>
            {SEARCH_MESSAGES.rebuildButton}
          </button>
        ) : null}
      </div>
      {noticeLine}
      {notes.length > 0 ? (
        <p role="status" className={styles.summary}>
          {summaryText(searchableCount, notes.length)}
        </p>
      ) : null}
      {groups.length === 0 ? (
        <p role="status" style={statusStyle}>
          {NOTE_MESSAGES.empty}
        </p>
      ) : (
        <div className={styles.groups}>
          {groups.map((group, index) => {
            const headingId = `${groupPrefix}-course-${index}`;
            return (
              <section key={group.key} aria-labelledby={headingId} className={styles.group}>
                <h4 id={headingId} className={styles.groupHeading}>
                  {group.label}
                </h4>
                <ul aria-label={`Notes in ${group.label}`} className={styles.list}>
                  {group.notes.map((note) => (
                    <li key={note.id} className={styles.row}>
                      <button
                        type="button"
                        className={styles.titleButton}
                        style={titleButtonStyle}
                        disabled={busy}
                        onClick={() => props.onOpen(note.id)}
                      >
                        {note.title}
                      </button>
                      <button
                        type="button"
                        className={styles.deleteButton}
                        style={deleteButtonStyle}
                        disabled={busy}
                        onClick={() => props.onAskDelete(note.id)}
                      >
                        Delete
                      </button>
                      <span className={styles.status}>{SEARCH_WORDS[searchStates[note.id] ?? "not"]}</span>
                      {confirmId === note.id ? (
                        <div role="group" aria-label="Confirm delete" className={styles.confirm}>
                          <p className={styles.confirmText}>{deleteQuestion(note.title)}</p>
                          <div className={styles.confirmButtons}>
                            <button type="button" style={buttonStyle} disabled={busy} onClick={() => props.onConfirmDelete(note.id)}>
                              {LIST_MESSAGES.confirmDelete}
                            </button>
                            <button type="button" style={buttonStyle} disabled={busy} onClick={props.onCancelDelete}>
                              {LIST_MESSAGES.cancel}
                            </button>
                          </div>
                        </div>
                      ) : null}
                    </li>
                  ))}
                </ul>
              </section>
            );
          })}
        </div>
      )}
    </>
  );
}
