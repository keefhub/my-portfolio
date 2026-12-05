"use client";

import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { ASK_MESSAGES } from "@/lib/admin/ask";
import { HISTORY_MESSAGES } from "@/lib/admin/history";
import { restoreNoteVersion } from "@/lib/admin/historyClient";
import { deleteQuestion, LIST_MESSAGES, type FieldErrors } from "@/lib/admin/list";
import { checkNote, emptyNote, groupNotes, NOTE_MESSAGES, type NoteContent, type NoteSummary } from "@/lib/admin/notes";
import { createHttpNotesStore, createHttpSearchStore, NoteGoneError } from "@/lib/admin/notesClient";
import {
  rebuildDoneMessage,
  rebuildFailedMessage,
  savedFailureMessage,
  SEARCH_MESSAGES,
  summaryText,
  type SearchCause,
} from "@/lib/admin/noteSearch";
import { sameContent, saveStateOf, type SaveState } from "@/lib/admin/saveState";
import { buttonStyle, FieldError, fieldProps, inputStyle, labelStyle, Notice, statusStyle, type NoticeKind } from "./formParts";
import HistoryPanel from "./HistoryPanel";
import { useLeaveGuard } from "./LeaveGuard";
import styles from "./notes.module.css";
import { EditorHeading } from "./SaveIndicator";

const store = createHttpNotesStore();
const searchStore = createHttpSearchStore();

type Phase = "loading" | "failed" | "ready";
type View = { mode: "list" } | { mode: "form"; id: string | null; opened: NoteContent };
type NoticeState = { kind: NoticeKind; text: string };
type SearchState = "searchable" | "not" | "pending";
type SearchMap = Record<string, SearchState>;

const SEARCH_WORDS: Record<SearchState, string> = {
  searchable: SEARCH_MESSAGES.searchable,
  not: SEARCH_MESSAGES.notYet,
  pending: SEARCH_MESSAGES.settingUp,
};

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

export default function NotesEditor(props: { openNoteId?: string | null } = {}): React.JSX.Element {
  const { openNoteId = null } = props;
  const { reportDirty, confirmLeave } = useLeaveGuard();
  const [phase, setPhase] = useState<Phase>("loading");
  const [notes, setNotes] = useState<NoteSummary[]>([]);
  const [view, setView] = useState<View>({ mode: "list" });
  const [fields, setFields] = useState<NoteContent>(emptyNote());
  const [errors, setErrors] = useState<FieldErrors>({});
  const [notice, setNotice] = useState<NoticeState | null>(null);
  const [confirmId, setConfirmId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [searchStates, setSearchStates] = useState<SearchMap>({});
  const [historyOpen, setHistoryOpen] = useState(false);
  const [historyTick, setHistoryTick] = useState(0);
  const busyRef = useRef(false);
  const mountedRef = useRef(false);
  const saveCountRef = useRef(0);
  const savedNoticeRef = useRef(0);
  const setUpCallsRef = useRef<Record<string, number>>({});
  const titleRef = useRef<HTMLTextAreaElement>(null);
  const textRef = useRef<HTMLTextAreaElement>(null);
  const groupPrefix = useId();

  useEffect(() => {
    let alive = true;
    mountedRef.current = true;
    Promise.all([store.list(), searchStore.states()]).then(
      ([loaded, loadedStates]) => {
        if (!alive) return;
        const map: SearchMap = {};
        for (const item of loadedStates) map[item.id] = item.searchable ? "searchable" : "not";
        setNotes(loaded);
        setSearchStates(map);
        setPhase("ready");
      },
      () => {
        if (alive) setPhase("failed");
      },
    );
    return () => {
      alive = false;
      mountedRef.current = false;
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
    setHistoryOpen(false);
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
      setHistoryOpen(false);
      setView({ mode: "form", id: note.id, opened: content });
    } catch (error) {
      setNotice({ kind: "alert", text: error instanceof NoteGoneError ? ASK_MESSAGES.noteGone : NOTE_MESSAGES.openFailed });
    } finally {
      endBusy();
    }
  };

  // A note handed in by the Ask area opens once per mount, after the list is first ready.
  const handedInRef = useRef(false);
  useEffect(() => {
    if (phase !== "ready" || handedInRef.current || typeof openNoteId !== "string") return;
    handedInRef.current = true;
    void openNote(openNoteId);
  });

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
      setSearchStates((previous) => {
        const { [id]: _removed, ...rest } = previous;
        return rest;
      });
      setConfirmId(null);
      setNotice({ kind: "success", text: NOTE_MESSAGES.deleted });
    } catch {
      setNotice({ kind: "alert", text: NOTE_MESSAGES.deleteFailed });
    } finally {
      endBusy();
    }
  };

  const startSetUp = async (id: string, saveNumber: number): Promise<void> => {
    const call = (setUpCallsRef.current[id] ?? 0) + 1;
    setUpCallsRef.current[id] = call;
    const current = (): boolean => mountedRef.current && setUpCallsRef.current[id] === call;
    const mark = (value: SearchState): void => setSearchStates((previous) => ({ ...previous, [id]: value }));
    const fail = (cause: SearchCause): void => {
      mark("not");
      const mayReplace = savedNoticeRef.current === saveNumber;
      setNotice((previous) =>
        mayReplace && previous !== null && previous.text === NOTE_MESSAGES.saved
          ? { kind: "alert", text: savedFailureMessage(cause) }
          : previous,
      );
    };
    let outcome;
    try {
      outcome = await searchStore.setUp(id);
    } catch {
      if (current()) fail("unreachable");
      return;
    }
    if (!current()) return;
    if (outcome.searchable) {
      mark("searchable");
    } else if (outcome.cause === "changed") {
      try {
        const latest = await searchStore.states();
        if (current()) mark(latest.some((item) => item.id === id && item.searchable) ? "searchable" : "not");
      } catch {
        if (current()) mark("not");
      }
    } else {
      fail(outcome.cause);
    }
  };

  const rebuild = async (): Promise<void> => {
    if (!startBusy()) return;
    setNotice({ kind: "status", text: SEARCH_MESSAGES.rebuilding });
    try {
      const outcome = await searchStore.rebuild();
      setSearchStates((previous) => {
        const next: SearchMap = { ...previous };
        for (const item of outcome.states) {
          if (previous[item.id] !== "pending") next[item.id] = item.searchable ? "searchable" : "not";
        }
        return next;
      });
      setNotice(
        outcome.failed === 0
          ? { kind: "success", text: rebuildDoneMessage(outcome.rebuilt) }
          : { kind: "alert", text: rebuildFailedMessage(outcome.cause) },
      );
    } catch {
      setNotice({ kind: "alert", text: rebuildFailedMessage("unreachable") });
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
      saveCountRef.current += 1;
      const saveNumber = saveCountRef.current;
      savedNoticeRef.current = saveNumber;
      setNotes((previous) => [saved, ...previous.filter((note) => note.id !== id)]);
      // A save that changed only the course leaves a searchable note searchable: the course is not part of what is set up.
      const unchangedSearchText =
        view.id !== null &&
        searchStates[id] === "searchable" &&
        content.title === view.opened.title &&
        content.text === view.opened.text;
      if (!unchangedSearchText) setSearchStates((previous) => ({ ...previous, [id]: "pending" }));
      setHistoryOpen(false);
      setView({ mode: "list" });
      setNotice({ kind: "success", text: NOTE_MESSAGES.saved });
      if (!unchangedSearchText) void startSetUp(id, saveNumber);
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
      setHistoryOpen(false);
      setView({ mode: "list" });
    });
  };

  const restoreVersion = async (versionId: string): Promise<boolean> => {
    if (view.mode !== "form" || view.id === null) return false;
    const id = view.id;
    if (!startBusy()) return false;
    setNotice(null);
    try {
      try {
        await restoreNoteVersion(id, versionId);
      } catch {
        if (mountedRef.current) setNotice({ kind: "alert", text: HISTORY_MESSAGES.restoreFailed });
        return false;
      }
      // The restored text is not what the stored pieces were cut from, so the note is set up again unless the
      // server already reports it searchable (a course-only change). The status read is not awaited.
      saveCountRef.current += 1;
      const saveNumber = saveCountRef.current;
      savedNoticeRef.current = saveNumber;
      const call = (setUpCallsRef.current[id] ?? 0) + 1;
      setUpCallsRef.current[id] = call;
      setSearchStates((previous) => ({ ...previous, [id]: "pending" }));
      void searchStore.states().then(
        (latest) => {
          if (!mountedRef.current || setUpCallsRef.current[id] !== call) return;
          if (latest.some((item) => item.id === id && item.searchable)) {
            setSearchStates((previous) => ({ ...previous, [id]: "searchable" }));
          } else {
            void startSetUp(id, saveNumber);
          }
        },
        () => {
          if (!mountedRef.current || setUpCallsRef.current[id] !== call) return;
          void startSetUp(id, saveNumber);
        },
      );
      let note;
      try {
        note = await store.get(id);
      } catch {
        if (mountedRef.current) {
          setNotice({ kind: "alert", text: HISTORY_MESSAGES.reloadFailed });
          setHistoryTick((n) => n + 1);
        }
        return false;
      }
      if (!mountedRef.current) return false;
      const content: NoteContent = { title: note.title, course: note.course, text: note.text };
      setErrors({});
      setFields(content);
      setView({ mode: "form", id, opened: content });
      setNotes((previous) => [{ id, title: content.title, course: content.course }, ...previous.filter((item) => item.id !== id)]);
      setNotice({ kind: "success", text: HISTORY_MESSAGES.restored });
      setHistoryTick((n) => n + 1);
      return true;
    } finally {
      endBusy();
    }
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
    const searchableCount = notes.filter((note) => searchStates[note.id] === "searchable").length;
    body = (
      <>
        <h3 className={styles.heading}>Notes</h3>
        <div className={styles.toolbar}>
          <button type="button" style={buttonStyle} disabled={busy} onClick={addNote}>
            Add note
          </button>
          {notes.length > 0 ? (
            <button type="button" className={styles.rebuildButton} style={buttonStyle} disabled={busy} onClick={() => void rebuild()}>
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
                        <span className={styles.status}>{SEARCH_WORDS[searchStates[note.id] ?? "not"]}</span>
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
        {view.id !== null ? (
          <>
            <div>
              <button
                type="button"
                aria-expanded={historyOpen}
                aria-controls="entry-history-panel"
                style={buttonStyle}
                disabled={busy}
                onClick={() => setHistoryOpen((open) => !open)}
              >
                {HISTORY_MESSAGES.toggle}
              </button>
            </div>
            {historyOpen ? (
              <div id="entry-history-panel" style={{ minWidth: 0 }}>
                <HistoryPanel
                  section="study-notes"
                  entryId={view.id}
                  refreshKey={historyTick}
                  unsaved={dirty}
                  busy={busy}
                  onRestore={restoreVersion}
                />
              </div>
            ) : null}
          </>
        ) : null}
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
