"use client";

import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { ASK_MESSAGES } from "@/lib/admin/ask";
import { HISTORY_MESSAGES } from "@/lib/admin/history";
import { restoreNoteVersion } from "@/lib/admin/historyClient";
import { LIST_MESSAGES, type FieldErrors } from "@/lib/admin/list";
import { checkNote, emptyNote, NOTE_MESSAGES, type NoteContent, type NoteSummary } from "@/lib/admin/notes";
import { createHttpNotesStore, createHttpSearchStore, NoteGoneError, NoteTopicError } from "@/lib/admin/notesClient";
import {
  rebuildDoneMessage,
  rebuildFailedMessage,
  savedFailureMessage,
  SEARCH_MESSAGES,
  type SearchCause,
  type SetUpOutcome,
} from "@/lib/admin/noteSearch";
import {
  mainCourseChanged,
  parentChange,
  placementProblem,
  savedCourse,
  subTopicsOf,
  TOPIC_MESSAGES,
} from "@/lib/admin/noteTopics";
import { sameContent, saveStateOf, type SaveState } from "@/lib/admin/saveState";
import { buttonProps, Notice, statusStyle, type NoticeKind } from "./formParts";
import { useLeaveGuard } from "./LeaveGuard";
import NoteForm from "./NoteForm";
import NoteList, { type SearchMap, type SearchState } from "./NoteList";
import FormWindow from "./FormWindow";
import { useNotesList } from "./useNotesList";
import styles from "./notes.module.css";
import { EditorHeading } from "./SaveIndicator";

const store = createHttpNotesStore();
const searchStore = createHttpSearchStore();

type View = { mode: "list" } | { mode: "form"; id: string | null; opened: NoteContent; openedParent: string | null };
type NoticeState = { kind: NoticeKind; text: string };

function grow(element: HTMLTextAreaElement | null): void {
  if (element === null) return;
  element.style.height = "auto";
  element.style.height = `${element.scrollHeight + element.offsetHeight - element.clientHeight}px`;
}

export default function NotesEditor(props: { openNoteId?: string | null } = {}): React.JSX.Element {
  const { openNoteId = null } = props;
  const { confirmLeave } = useLeaveGuard();
  const { phase, notes, setNotes, searchStates, setSearchStates, reload } = useNotesList();
  const [view, setView] = useState<View>({ mode: "list" });
  const [fields, setFields] = useState<NoteContent>(emptyNote());
  const [errors, setErrors] = useState<FieldErrors>({});
  const [notice, setNotice] = useState<NoticeState | null>(null);
  const [confirmId, setConfirmId] = useState<string | null>(null);
  const [confirmSubTopics, setConfirmSubTopics] = useState(0);
  const [busy, setBusy] = useState(false);
  const [parentId, setParentId] = useState<string | null>(null);
  const typedCourseRef = useRef("");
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
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const dirty = view.mode === "form" && (!sameContent(view.opened, fields) || view.openedParent !== parentId);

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
    setParentId(null);
    typedCourseRef.current = "";
    setView({ mode: "form", id: null, opened: emptyNote(), openedParent: null });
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
      typedCourseRef.current = content.course;
      setParentId(note.parentId);
      setHistoryOpen(false);
      setView({ mode: "form", id: note.id, opened: content, openedParent: note.parentId });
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
    setConfirmSubTopics(subTopicsOf(notes, id).length);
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
      await store.remove(id, confirmSubTopics);
      const gone = new Set([id, ...subTopicsOf(notes, id).map((sub) => sub.id)]);
      setNotes((previous) => previous.filter((note) => !gone.has(note.id)));
      setSearchStates((previous) => Object.fromEntries(Object.entries(previous).filter(([key]) => !gone.has(key))));
      setConfirmId(null);
      setNotice({ kind: "success", text: NOTE_MESSAGES.deleted });
    } catch (error) {
      if (error instanceof NoteTopicError && error.problem === "sub-topics-changed") {
        const title = notes.find((note) => note.id === id)?.title ?? "";
        setConfirmId(null);
        reload();
        setNotice({ kind: "alert", text: TOPIC_MESSAGES["sub-topics-changed"](title) });
      } else {
        setNotice({ kind: "alert", text: NOTE_MESSAGES.deleteFailed });
      }
    } finally {
      endBusy();
    }
  };

  // Takes the next set-up token of a note and answers whether it is still the latest and the editor still mounted.
  // A later claim makes every earlier answer false, so a stale set-up reply is ignored.
  const claimSetUp = (id: string): (() => boolean) => {
    const call = (setUpCallsRef.current[id] ?? 0) + 1;
    setUpCallsRef.current[id] = call;
    return () => mountedRef.current && setUpCallsRef.current[id] === call;
  };

  const startSetUp = async (id: string, saveNumber: number): Promise<void> => {
    const current = claimSetUp(id);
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
    let outcome: SetUpOutcome;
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
    const moved = view.id !== null && parentId !== view.openedParent;
    const problem = view.id === null || moved ? placementProblem({ noteId: view.id, parentId, rows: notes }) : null;
    if (problem !== null) {
      setNotice({ kind: "alert", text: TOPIC_MESSAGES[problem](content.title) });
      endBusy();
      return;
    }
    try {
      let id: string;
      if (view.id === null) {
        id = await store.add(content, parentId);
      } else {
        await store.update(view.id, content, moved ? parentId : undefined);
        id = view.id;
      }
      const saved: NoteSummary = {
        id,
        title: content.title,
        course: savedCourse(parentId, content.course, notes),
        parentId,
      };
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
      if (moved || mainCourseChanged({ noteId: view.id, parentId, course: content.course, openedCourse: view.opened.course })) {
        reload();
      }
      if (!unchangedSearchText) void startSetUp(id, saveNumber);
    } catch (error) {
      setNotice({
        kind: "alert",
        text: error instanceof NoteTopicError ? TOPIC_MESSAGES[error.problem](content.title) : NOTE_MESSAGES.saveFailed,
      });
    } finally {
      endBusy();
    }
  };

  const cancelForm = (): void => {
    if (busyRef.current) return;
    setNotice(null);
    setErrors({});
    setHistoryOpen(false);
    setView({ mode: "list" });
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
      const current = claimSetUp(id);
      setSearchStates((previous) => ({ ...previous, [id]: "pending" }));
      void searchStore.states().then(
        (latest) => {
          if (!current()) return;
          if (latest.some((item) => item.id === id && item.searchable)) {
            setSearchStates((previous) => ({ ...previous, [id]: "searchable" }));
          } else {
            void startSetUp(id, saveNumber);
          }
        },
        () => {
          if (!current()) return;
          void startSetUp(id, saveNumber);
        },
      );
      let note: Awaited<ReturnType<typeof store.get>>;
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
      typedCourseRef.current = content.course;
      setParentId(note.parentId);
      setView({ mode: "form", id, opened: content, openedParent: note.parentId });
      setNotes((previous) => [
        { id, title: content.title, course: content.course, parentId: note.parentId },
        ...previous.filter((item) => item.id !== id),
      ]);
      if (note.parentId === null && content.course !== view.opened.course) reload();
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

  const changeParent = (next: string | null): void => {
    const result = parentChange({
      next,
      currentParentId: parentId,
      formCourse: fields.course,
      typedCourse: typedCourseRef.current,
      notes,
    });
    typedCourseRef.current = result.typedCourse;
    const { course } = result;
    if (course !== null) setFields((previous) => ({ ...previous, course }));
    setParentId(next);
    setErrors((previous) => (previous.course === undefined ? previous : { ...previous, course: undefined }));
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
    body = (
      <>
        <Notice kind="alert" text={NOTE_MESSAGES.loadFailed} />
        <div>
          <button type="button" {...buttonProps("secondary")} onClick={reload}>
            {NOTE_MESSAGES.retry}
          </button>
        </div>
      </>
    );
  } else {
    body = (
      <>
        <NoteList
          notes={notes}
          searchStates={searchStates}
          busy={busy}
          confirmId={confirmId}
          confirmSubTopics={confirmSubTopics}
          noticeLine={view.mode === "list" ? noticeLine : null}
          groupPrefix={groupPrefix}
          onAdd={addNote}
          onRebuild={() => void rebuild()}
          onOpen={(id) => void openNote(id)}
          onAskDelete={askDelete}
          onConfirmDelete={(id) => void confirmDelete(id)}
          onCancelDelete={cancelDelete}
        />
        {view.mode === "form" ? (
          <FormWindow
            title={view.id === null ? "Add note" : "Edit note"}
            thing="note"
            formId="note-form"
            size="wide"
            dirty={dirty}
            busy={busy}
            onClose={cancelForm}
          >
            {({ formId }) => (
            <NoteForm
              id={view.id}
              formId={formId}
              fields={fields}
              notes={notes}
              parentId={parentId}
              isSubTopic={parentId !== null}
              onParentChange={changeParent}
              onOpenNote={(noteId) => confirmLeave(() => void openNote(noteId))}
              errors={errors}
              busy={busy}
              dirty={dirty}
              noticeLine={noticeLine}
              historyOpen={historyOpen}
              historyTick={historyTick}
              titleRef={titleRef}
              textRef={textRef}
              onChange={change}
              onSubmit={(event) => void save(event)}
              onToggleHistory={() => setHistoryOpen((open) => !open)}
              onRestore={restoreVersion}
            />
            )}
          </FormWindow>
        ) : null}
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
