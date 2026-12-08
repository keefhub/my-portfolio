"use client";

import { useEffect, useId, useRef, useState } from "react";
import {
  NOTE_LIMIT,
  NOTE_MESSAGES,
  checkNoteText,
  noteDeleteQuestion,
  notePreview,
  noteProblemMessage,
  type TaskNote,
} from "@/lib/admin/taskNotes";
import { formatDay } from "@/lib/admin/calendar";
import { LIST_MESSAGES } from "@/lib/admin/list";
import { buttonStyle, inputStyle, labelStyle } from "./formParts";
import styles from "./taskBoard.module.css";

type Outcome = { ok: true } | { ok: false; message: string };

type Props = {
  notes: TaskNote[];
  busy: boolean;
  onAdd: (text: string) => Promise<Outcome>;
  onChangeText: (id: string, text: string) => Promise<Outcome>;
  onRemove: (id: string) => Promise<Outcome>;
};

// The control to focus once an action has settled and the board is no longer busy.
type FocusTarget =
  | { kind: "add" }
  | { kind: "editField" }
  | { kind: "confirmCancel" }
  | { kind: "edit"; id: string }
  | { kind: "remove"; id: string };

const textareaFieldStyle: React.CSSProperties = { ...inputStyle, minHeight: 88, resize: "vertical" };

export default function TaskNotes(props: Props): React.JSX.Element {
  const { notes, busy, onAdd, onChangeText, onRemove } = props;
  const headingId = useId();
  const [addText, setAddText] = useState("");
  const [editing, setEditing] = useState<{ id: string; text: string } | null>(null);
  const [removing, setRemoving] = useState<string | null>(null);
  const [alertText, setAlertText] = useState<string | null>(null);

  const pendingFocus = useRef<FocusTarget | null>(null);
  const addRef = useRef<HTMLTextAreaElement | null>(null);
  const editFieldRef = useRef<HTMLTextAreaElement | null>(null);
  const confirmCancelRef = useRef<HTMLButtonElement | null>(null);
  const [editNodes] = useState(() => new Map<string, HTMLButtonElement>());
  const [removeNodes] = useState(() => new Map<string, HTMLButtonElement>());

  useEffect(() => {
    const target = pendingFocus.current;
    if (target === null || busy) return;
    let element: HTMLElement | null | undefined = null;
    switch (target.kind) {
      case "add":
        element = addRef.current;
        break;
      case "editField":
        element = editFieldRef.current;
        break;
      case "confirmCancel":
        element = confirmCancelRef.current;
        break;
      case "edit":
        element = editNodes.get(target.id);
        break;
      case "remove":
        element = removeNodes.get(target.id);
        break;
    }
    // Keep the target until its element is on the page, so an early idle render does not drop it.
    if (!element) return;
    pendingFocus.current = null;
    element.focus();
  }, [busy, notes, editing, removing, alertText, editNodes, removeNodes]);

  const removingNote = removing === null ? undefined : notes.find((note) => note.id === removing);
  const removeOpen = removingNote !== undefined;

  function bind(nodes: Map<string, HTMLButtonElement>, id: string): (node: HTMLButtonElement | null) => void {
    return (node) => {
      if (node) nodes.set(id, node);
      else nodes.delete(id);
    };
  }

  async function submitAdd(event: React.FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    if (busy) return;
    setAlertText(null);
    const checked = checkNoteText(addText);
    if (!checked.ok) {
      setAlertText(noteProblemMessage(checked.problem));
      return;
    }
    if (notes.length >= NOTE_LIMIT) {
      setAlertText(noteProblemMessage("too-many"));
      return;
    }
    pendingFocus.current = { kind: "add" };
    const result = await onAdd(checked.text);
    if (result.ok) setAddText("");
    else setAlertText(result.message);
  }

  function openEdit(note: TaskNote): void {
    if (busy) return;
    setAlertText(null);
    setRemoving(null);
    setEditing({ id: note.id, text: note.text });
    pendingFocus.current = { kind: "editField" };
  }

  function cancelEdit(id: string): void {
    if (busy) return;
    setAlertText(null);
    setEditing(null);
    pendingFocus.current = { kind: "edit", id };
  }

  async function submitEdit(event: React.FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    if (busy || editing === null) return;
    setAlertText(null);
    const checked = checkNoteText(editing.text);
    if (!checked.ok) {
      setAlertText(noteProblemMessage(checked.problem));
      return;
    }
    const id = editing.id;
    const result = await onChangeText(id, checked.text);
    if (result.ok) {
      pendingFocus.current = { kind: "edit", id };
      setEditing(null);
    } else {
      setAlertText(result.message);
    }
  }

  function openRemove(note: TaskNote): void {
    if (busy) return;
    setAlertText(null);
    setEditing(null);
    setRemoving(note.id);
    pendingFocus.current = { kind: "confirmCancel" };
  }

  function cancelRemove(id: string): void {
    if (busy) return;
    setAlertText(null);
    setRemoving(null);
    pendingFocus.current = { kind: "remove", id };
  }

  async function confirmRemove(id: string): Promise<void> {
    if (busy) return;
    setAlertText(null);
    const result = await onRemove(id);
    if (result.ok) {
      pendingFocus.current = { kind: "add" };
      setRemoving(null);
    } else {
      setAlertText(result.message);
    }
  }

  function renderNote(note: TaskNote): React.JSX.Element {
    if (editing !== null && editing.id === note.id) {
      return (
        <li key={note.id} className={styles.noteRow}>
          <form aria-label="Change note" noValidate className={styles.noteForm} onSubmit={submitEdit}>
            <label style={labelStyle}>
              Note text
              <textarea
                ref={editFieldRef}
                rows={4}
                style={textareaFieldStyle}
                value={editing.text}
                onChange={(event) => setEditing({ id: note.id, text: event.target.value })}
              />
            </label>
            <div className={styles.noteButtons}>
              <button type="submit" style={buttonStyle} disabled={busy}>
                Save note
              </button>
              <button type="button" style={buttonStyle} onClick={() => cancelEdit(note.id)}>
                {LIST_MESSAGES.cancel}
              </button>
            </div>
          </form>
        </li>
      );
    }
    const preview = notePreview(note.text, 40);
    return (
      <li key={note.id} className={styles.noteRow}>
        <div className={styles.noteDate}>
          <time dateTime={note.date}>{formatDay(note.date)}</time>
          {note.edited ? <span>{NOTE_MESSAGES.edited}</span> : null}
        </div>
        <p className={styles.noteText}>{note.text}</p>
        <div className={styles.noteButtons}>
          <button
            ref={bind(editNodes, note.id)}
            type="button"
            style={buttonStyle}
            aria-label={`Edit note ${preview}`}
            disabled={busy}
            onClick={() => openEdit(note)}
          >
            Edit
          </button>
          <button
            ref={bind(removeNodes, note.id)}
            type="button"
            style={buttonStyle}
            aria-label={`Delete note ${preview}`}
            disabled={busy}
            onClick={() => openRemove(note)}
          >
            Delete
          </button>
        </div>
        {removingNote !== undefined && removingNote.id === note.id ? (
          <div
            role="group"
            aria-label="Confirm note deletion"
            className={styles.noteConfirm}
            onKeyDown={(event) => {
              if (event.key === "Escape" && !busy) {
                event.stopPropagation();
                cancelRemove(note.id);
              }
            }}
          >
            <p className={styles.question}>{noteDeleteQuestion(note.text)}</p>
            {alertText !== null ? (
              <p role="alert" className={styles.noteAlert}>
                {alertText}
              </p>
            ) : null}
            <div className={styles.noteButtons}>
              <button
                ref={confirmCancelRef}
                type="button"
                style={buttonStyle}
                disabled={busy}
                onClick={() => cancelRemove(note.id)}
              >
                {LIST_MESSAGES.cancel}
              </button>
              <button type="button" style={buttonStyle} disabled={busy} onClick={() => void confirmRemove(note.id)}>
                Delete this note
              </button>
            </div>
          </div>
        ) : null}
      </li>
    );
  }

  return (
    <div role="group" aria-labelledby={headingId} className={styles.notes}>
      <p id={headingId} className={styles.detailText}>
        Dated notes
      </p>
      {notes.length === 0 ? (
        <p className={styles.detailText}>{NOTE_MESSAGES.empty}</p>
      ) : (
        <ul aria-label="Notes newest first" className={styles.noteList}>
          {notes.map(renderNote)}
        </ul>
      )}
      {alertText !== null && !removeOpen ? (
        <p role="alert" className={styles.noteAlert}>
          {alertText}
        </p>
      ) : null}
      <form aria-label="Add dated note" noValidate className={styles.noteForm} onSubmit={submitAdd}>
        <label style={labelStyle}>
          New note
          <textarea
            ref={addRef}
            rows={4}
            style={textareaFieldStyle}
            value={addText}
            onChange={(event) => setAddText(event.target.value)}
          />
        </label>
        <div className={styles.noteButtons}>
          <button type="submit" style={buttonStyle} disabled={busy}>
            Add note
          </button>
        </div>
      </form>
    </div>
  );
}
