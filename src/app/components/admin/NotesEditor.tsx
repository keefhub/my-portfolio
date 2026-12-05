"use client";

import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { deleteQuestion, LIST_MESSAGES, type FieldErrors } from "@/lib/admin/list";
import { checkNote, emptyNote, groupNotes, NOTE_MESSAGES, type NoteContent, type NoteSummary } from "@/lib/admin/notes";
import { createHttpNotesStore } from "@/lib/admin/notesClient";
import { sameContent, saveStateOf, type SaveState } from "@/lib/admin/saveState";
import { buttonStyle, FieldError, fieldProps, inputStyle, labelStyle, Notice, statusStyle, type NoticeKind } from "./formParts";
import { useLeaveGuard } from "./LeaveGuard";
import styles from "./notes.module.css";
import { EditorHeading } from "./SaveIndicator";

const store = createHttpNotesStore();

type Phase = "loading" | "failed" | "ready";
type View = { mode: "list" } | { mode: "form"; id: string | null; opened: NoteContent };
type NoticeState = { kind: NoticeKind; text: string };

const LINE_BREAKS = /\r\n|\r|\n/g;

function grow(element: HTMLTextAreaElement | null): void {
  if (element === null) return;
  element.style.height = "auto";
  element.style.height = `${element.scrollHeight + element.offsetHeight - element.clientHeight}px`;
}

const titleButtonStyle: React.CSSProperties = { ...buttonStyle, padding: "10px 12px", textAlign: "left" };
const deleteButtonStyle: React.CSSProperties = { ...buttonStyle, color: "var(--foreground-soft)" };
const textareaBase: React.CSSProperties = {
  ...inputStyle,
  display: "block",
  overflow: "hidden",
  resize: "none",
};

export default function NotesEditor(): React.JSX.Element {
  const { reportDirty, confirmLeave } = useLeaveGuard();
  const [phase, setPhase] = useState<Phase>("loading");
  const [notes, setNotes] = useState<NoteSummary[]>([]);
  const [view, setView] = useState<View>({ mode: "list" });
  const [fields, setFields] = useState<NoteContent>(emptyNote());
  const [errors, setErrors] = useState<FieldErrors>({});
  const [notice, setNotice] = useState<NoticeState | null>(null);
  const [confirmId, setConfirmId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const titleRef = useRef<HTMLTextAreaElement>(null);
  const textRef = useRef<HTMLTextAreaElement>(null);
  const groupPrefix = useId();

  useEffect(() => {
    let alive = true;
    store.list().then(
      (loaded) => {
        if (!alive) return;
        setNotes(loaded);
        setPhase("ready");
      },
      () => {
        if (alive) setPhase("failed");
      },
    );
    return () => {
      alive = false;
    };
  }, []);

  const dirty = view.mode === "form" && !sameContent(view.opened, fields);

  useEffect(() => {
    reportDirty(dirty);
  }, [dirty, reportDirty]);

  useEffect(() => {
    return () => reportDirty(false);
  }, [reportDirty]);

  const formOpen = view.mode === "form";
  useLayoutEffect(() => {
    if (!formOpen) return;
    grow(titleRef.current);
    grow(textRef.current);
  }, [formOpen, fields.title, fields.text]);

  const startBusy = (): boolean => {
    if (busyRef.current) return false;
    busyRef.current = true;
    setBusy(true);
    return true;
  };
  const endBusy = (): void => {
    busyRef.current = false;
    setBusy(false);
  };

  const addNote = (): void => {
    if (busyRef.current) return;
    setNotice(null);
    setConfirmId(null);
    setErrors({});
    setFields(emptyNote());
    setView({ mode: "form", id: null, opened: emptyNote() });
  };

  const openNote = async (id: string): Promise<void> => {
    if (!startBusy()) return;
    setNotice(null);
    setConfirmId(null);
    try {
      const note = await store.get(id);
      const content: NoteContent = { title: note.title, course: note.course, text: note.text };
      setErrors({});
      setFields(content);
      setView({ mode: "form", id: note.id, opened: content });
    } catch {
      setNotice({ kind: "alert", text: NOTE_MESSAGES.openFailed });
    } finally {
      endBusy();
    }
  };

  const askDelete = (id: string): void => {
    if (busyRef.current) return;
    setNotice(null);
    setConfirmId(id);
  };

  const cancelDelete = (): void => {
    if (busyRef.current) return;
    setNotice(null);
    setConfirmId(null);
  };

  const confirmDelete = async (id: string): Promise<void> => {
    if (!startBusy()) return;
    setNotice(null);
    try {
      await store.remove(id);
      setNotes((previous) => previous.filter((note) => note.id !== id));
      setConfirmId(null);
      setNotice({ kind: "success", text: NOTE_MESSAGES.deleted });
    } catch {
      setNotice({ kind: "alert", text: NOTE_MESSAGES.deleteFailed });
    } finally {
      endBusy();
    }
  };

  const save = async (event: React.FormEvent<HTMLFormElement>): Promise<void> => {
    event.preventDefault();
    if (view.mode !== "form" || busyRef.current) return;
    setNotice(null);
    const check = checkNote(fields);
    if (!check.ok) {
      setErrors(check.errors);
      return;
    }
    setErrors({});
    if (!startBusy()) return;
    setNotice({ kind: "status", text: LIST_MESSAGES.saving });
    const content = check.content;
    try {
      let id: string;
      if (view.id === null) {
        id = await store.add(content);
      } else {
        await store.update(view.id, content);
        id = view.id;
      }
      const saved: NoteSummary = { id, title: content.title, course: content.course };
      setNotes((previous) => [saved, ...previous.filter((note) => note.id !== id)]);
      setView({ mode: "list" });
      setNotice({ kind: "success", text: NOTE_MESSAGES.saved });
    } catch {
      setNotice({ kind: "alert", text: NOTE_MESSAGES.saveFailed });
    } finally {
      endBusy();
    }
  };

  const cancelForm = (): void => {
    if (busyRef.current) return;
    setNotice(null);
    confirmLeave(() => {
      setErrors({});
      setView({ mode: "list" });
    });
  };

  const change = (name: keyof NoteContent, value: string): void => {
    setFields((previous) => ({ ...previous, [name]: value }));
    setErrors((previous) => (previous[name] === undefined ? previous : { ...previous, [name]: undefined }));
  };

  let state: SaveState | null = null;
  if (phase === "ready") state = view.mode === "list" ? "saved" : saveStateOf(view.opened, fields);

  const noticeLine = notice === null ? null : <Notice kind={notice.kind} text={notice.text} />;

  let body: React.JSX.Element;
  if (phase === "loading") {
    body = (
      <p role="status" style={statusStyle}>
        Loading notes…
      </p>
    );
  } else if (phase === "failed") {
    body = <Notice kind="alert" text={NOTE_MESSAGES.loadFailed} />;
  } else if (view.mode === "list") {
    const groups = groupNotes(notes);
    body = (
      <>
        <h3 className={styles.heading}>Notes</h3>
        <div className={styles.toolbar}>
          <button type="button" style={buttonStyle} disabled={busy} onClick={addNote}>
            Add note
          </button>
        </div>
        {noticeLine}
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
                          onClick={() => void openNote(note.id)}
                        >
                          {note.title}
                        </button>
                        <button
                          type="button"
                          className={styles.deleteButton}
                          style={deleteButtonStyle}
                          disabled={busy}
                          onClick={() => askDelete(note.id)}
                        >
                          Delete
                        </button>
                        {confirmId === note.id ? (
                          <div role="group" aria-label="Confirm delete" className={styles.confirm}>
                            <p className={styles.confirmText}>{deleteQuestion(note.title)}</p>
                            <div className={styles.confirmButtons}>
                              <button type="button" style={buttonStyle} disabled={busy} onClick={() => void confirmDelete(note.id)}>
                                {LIST_MESSAGES.confirmDelete}
                              </button>
                              <button type="button" style={buttonStyle} disabled={busy} onClick={cancelDelete}>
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
  } else {
    body = (
      <>
        <h3 className={styles.heading}>{view.id === null ? "Add note" : "Edit note"}</h3>
        {noticeLine}
        <form noValidate className={styles.form} onSubmit={(event) => void save(event)}>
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
              onChange={(event) => change("title", event.target.value.replace(LINE_BREAKS, " "))}
              onKeyDown={(event) => {
                if (event.key === "Enter") event.preventDefault();
              }}
              {...fieldProps("note-title-error", errors.title)}
            />
            <FieldError id="note-title-error" text={errors.title} />
          </div>
          <div className={styles.field}>
            <label htmlFor="note-course" className={styles.label} style={labelStyle}>
              Course
            </label>
            <input
              id="note-course"
              type="text"
              value={fields.course}
              disabled={busy}
              style={inputStyle}
              onChange={(event) => change("course", event.target.value)}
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
              onChange={(event) => change("text", event.target.value)}
              {...fieldProps("note-text-error", errors.text)}
            />
            <FieldError id="note-text-error" text={errors.text} />
          </div>
          <div className={styles.formButtons}>
            <button type="submit" style={buttonStyle} disabled={busy}>
              Save
            </button>
            <button type="button" style={buttonStyle} disabled={busy} onClick={cancelForm}>
              Cancel
            </button>
          </div>
        </form>
      </>
    );
  }

  return (
    <section aria-label="Knowledge base editor" className={styles.screen}>
      <EditorHeading heading="Knowledge base" state={state} />
      {body}
    </section>
  );
}
