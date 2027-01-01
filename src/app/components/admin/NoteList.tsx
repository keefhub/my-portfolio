"use client";

import { LIST_MESSAGES } from "@/lib/admin/list";
import { NOTE_MESSAGES, type NoteSummary } from "@/lib/admin/notes";
import { deleteTopicQuestion, topicTree } from "@/lib/admin/noteTopics";
import { SEARCH_MESSAGES, summaryText } from "@/lib/admin/noteSearch";
import { buttonProps, statusStyle, buttonClass } from "./formParts";
import styles from "./notes.module.css";

export type SearchState = "searchable" | "not" | "pending";
export type SearchMap = Record<string, SearchState>;

const SEARCH_WORDS: Record<SearchState, string> = {
  searchable: SEARCH_MESSAGES.searchable,
  not: SEARCH_MESSAGES.notYet,
  pending: SEARCH_MESSAGES.settingUp,
};

const titleButtonStyle: React.CSSProperties = { padding: "10px 12px", textAlign: "left" };
const deleteButtonStyle: React.CSSProperties = { color: "var(--foreground-soft)" };

type RowProps = {
  note: NoteSummary;
  subs: NoteSummary[];
  searchStates: SearchMap;
  busy: boolean;
  confirmId: string | null;
  confirmSubTopics: number;
  onOpen: (id: string) => void;
  onAskDelete: (id: string) => void;
  onConfirmDelete: (id: string) => void;
  onCancelDelete: () => void;
};

// One row of a main or a sub topic; a main topic draws its sub topics in a nested list.
function NoteRow(props: RowProps): React.JSX.Element {
  const { note, subs, searchStates, busy, confirmId, confirmSubTopics } = props;
  return (
    <li className={styles.row}>
      <button type="button" {...buttonProps("secondary")} className={buttonClass("secondary", styles.titleButton)} style={titleButtonStyle} disabled={busy} onClick={() => props.onOpen(note.id)}>
        {note.title}
      </button>
      <button type="button" {...buttonProps("secondary")} className={buttonClass("secondary", styles.deleteButton)} style={deleteButtonStyle} disabled={busy} onClick={() => props.onAskDelete(note.id)}>
        Delete
      </button>
      <span className={styles.status}>{SEARCH_WORDS[searchStates[note.id] ?? "not"]}</span>
      {confirmId === note.id ? (
        <div role="group" aria-label="Confirm delete" className={styles.confirm}>
          <p className={styles.confirmText}>{deleteTopicQuestion(note.title, confirmSubTopics)}</p>
          <div className={styles.confirmButtons}>
            <button type="button" {...buttonProps("secondary")} disabled={busy} onClick={() => props.onConfirmDelete(note.id)}>
              {LIST_MESSAGES.confirmDelete}
            </button>
            <button type="button" {...buttonProps("secondary")} disabled={busy} onClick={props.onCancelDelete}>
              {LIST_MESSAGES.cancel}
            </button>
          </div>
        </div>
      ) : null}
      {subs.length > 0 ? (
        <ul aria-label={`Sub topics of ${note.title}`} className={styles.subList}>
          {subs.map((sub) => (
            <NoteRow key={sub.id} {...props} note={sub} subs={[]} />
          ))}
        </ul>
      ) : null}
    </li>
  );
}

// The notes list, grouped by course. Presentational: every state and handler comes from NotesEditor.
export default function NoteList(props: {
  notes: NoteSummary[];
  searchStates: SearchMap;
  busy: boolean;
  confirmId: string | null;
  confirmSubTopics: number;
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
  const groups = topicTree(notes);
  const searchableCount = notes.filter((note) => searchStates[note.id] === "searchable").length;
  return (
    <>
      <h3 className={styles.heading}>Notes</h3>
      <div className={styles.toolbar}>
        <button type="button" {...buttonProps("secondary")} disabled={busy} onClick={props.onAdd}>
          Add note
        </button>
        {notes.length > 0 ? (
          <button type="button" {...buttonProps("secondary")} className={buttonClass("secondary", styles.rebuildButton)} disabled={busy} onClick={props.onRebuild}>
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
                  {group.mains.map(({ note, subs }) => (
                    <NoteRow key={note.id} note={note} subs={subs} {...props} />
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
