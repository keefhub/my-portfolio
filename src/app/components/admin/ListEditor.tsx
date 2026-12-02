"use client";

import { useEffect, useRef, useState } from "react";
import { GripVertical } from "lucide-react";
import {
  LIST_MESSAGES,
  changedPositions,
  deleteQuestion,
  dragHandleLabel,
  dropIndex,
  failureMessage,
  moveEntry,
  reorderEntry,
  sortEntries,
  topPosition,
  visibleEntries,
  type FieldErrors,
  type ListCheck,
  type ListEntry,
  type ListMove,
  type ListStore,
} from "@/lib/admin/list";
import {
  Notice,
  buttonStyle,
  errorStyle,
  statusStyle,
  type NoticeKind,
} from "./formParts";
import {
  SEARCH_MESSAGES,
  itemsFromEntries,
  type SearchItem,
  type SearchStatus,
} from "@/lib/admin/search";
import type { CountedId } from "@/lib/admin/sections";
import { sameContent, saveStateOf } from "@/lib/admin/saveState";
import { HISTORY_MESSAGES, type HistorySection } from "@/lib/admin/history";
import { restoreVersion } from "@/lib/admin/historyClient";
import { EditorHeading } from "./SaveIndicator";
import HistoryPanel from "./HistoryPanel";
import { useAutosave } from "./useAutosave";
import { useLeaveGuard } from "./LeaveGuard";
import styles from "./entryList.module.css";

export type ListFieldsProps<T> = {
  value: T;
  onChange: (next: T) => void;
  errors: FieldErrors;
  disabled: boolean;
  mode: "add" | "edit";
  saveNow: (next: T) => void;
};

export type ListColumn<T> = {
  key: string;
  header: string;
  render: (content: T) => React.ReactNode;
};

export type ListFilterChoice<T> = {
  id: string;
  label: string;
  matches: (content: T) => boolean;
  noMatchText: string;
};

export type ListFilter<T> = {
  label: string;
  choices: readonly ListFilterChoice<T>[];
  showAllLabel: string;
};

export function StatusBadge(props: {
  tone: "published" | "draft";
  text: string;
}): React.JSX.Element {
  return (
    <span
      className={
        props.tone === "published" ? styles.badgePublished : styles.badgeDraft
      }
    >
      {props.text}
    </span>
  );
}

export type ListEditorProps<T> = {
  heading: string;
  savingOn?: boolean;
  store: ListStore<T>;
  label: (content: T) => string;
  emptyContent: () => T;
  check: (draft: T) => ListCheck<T>;
  renderFields: (props: ListFieldsProps<T>) => React.ReactNode;
  emptyText?: string;
  listLabel?: string;
  addLabel?: string;
  newPosition?: (entries: readonly ListEntry<T>[]) => number;
  columns: readonly ListColumn<T>[];
  filter?: ListFilter<T>;
  deleteText?: (content: T) => string;
  movable?: boolean;
  order?: (entries: readonly ListEntry<T>[]) => ListEntry<T>[];
  saveFailure?: (error: unknown) => string | null;
  hideFormActions?: boolean;
  openEntryId?: string | null;
  search?: {
    section: CountedId;
    title: (content: T) => string;
    status?: (content: T) => SearchStatus;
    report: (section: CountedId, items: SearchItem[]) => void;
  };
};

type LoadState = "loading" | "failed" | "ready";
type Message = { kind: NoticeKind; text: string } | null;
type ReorderControl = "up" | "down" | "handle";
type FormState = { mode: "add" } | { mode: "edit"; id: string };

const {
  cursor: _cursor,
  color: _color,
  padding: _padding,
  background: _background,
  ...handleStyle
} = buttonStyle;

const rowButtonsStyle: React.CSSProperties = {
  display: "flex",
  flexWrap: "wrap",
  gap: 8,
};

function FieldsHost<T>(props: {
  render: (fields: ListFieldsProps<T>) => React.ReactNode;
  fields: ListFieldsProps<T>;
}): React.JSX.Element {
  return <>{props.render(props.fields)}</>;
}

export default function ListEditor<T>(
  props: ListEditorProps<T>,
): React.JSX.Element {
  const { heading, store, label, emptyContent, check, renderFields } = props;
  const savingOn = props.savingOn ?? true;
  const emptyText = props.emptyText ?? LIST_MESSAGES.empty;
  const listLabel = props.listLabel ?? `${heading} entries`;
  const addLabel = props.addLabel ?? "Add entry";
  const newPosition = props.newPosition ?? topPosition;
  const movable = props.movable ?? true;
  const { order, saveFailure } = props;
  const hideFormActions = props.hideFormActions ?? false;
  const [loadState, setLoadState] = useState<LoadState>("loading");
  const [entries, setEntries] = useState<ListEntry<T>[]>([]);
  const [form, setForm] = useState<FormState | null>(null);
  const [draft, setDraft] = useState<T | null>(null);
  const [baseline, setBaseline] = useState<T | null>(null);
  const guard = useLeaveGuard();
  const [errors, setErrors] = useState<FieldErrors>({});
  const [message, setMessage] = useState<Message>(null);
  const [confirming, setConfirming] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [historyTick, setHistoryTick] = useState(0);
  const [choiceId, setChoiceId] = useState("all");
  const pendingFocus = useRef<{ id: string; control: ReorderControl } | null>(
    null,
  );
  const busyRef = useRef(false);
  const [drag, setDrag] = useState<{ id: string; target: number } | null>(null);
  const dragRef = useRef<{ id: string; target: number } | null>(null);
  const mounted = useRef(true);
  const searchRef = useRef(props.search);
  searchRef.current = props.search;
  const focusHeadingRef = useRef(false);
  const headingRef = useRef<HTMLHeadingElement | null>(null);
  const openIdRef = useRef(props.openEntryId);
  const openFormRef = useRef<(next: FormState, content: T) => void>(() => {});

  const draftRef = useRef<T | null>(null);
  const baselineRef = useRef<T | null>(null);
  const formRef = useRef<FormState | null>(null);
  const inflightRef = useRef<{ promise: Promise<boolean>; sent: T } | null>(
    null,
  );

  useEffect(() => {
    openFormRef.current = openForm;
    draftRef.current = draft;
    baselineRef.current = baseline;
    formRef.current = form;
  });

  const canAutosave =
    loadState === "ready" &&
    form !== null &&
    form.mode === "edit" &&
    draft !== null &&
    baseline !== null &&
    !sameContent(baseline, draft);
  const autosaveWait = useAutosave({
    enabled: canAutosave,
    version: draft,
    onDue: () => {
      void runAutosave();
    },
  });

  useEffect(() => {
    if (loadState !== "ready") return;
    const current = searchRef.current;
    if (current === undefined) return;
    current.report(
      current.section,
      itemsFromEntries(current.section, entries, current.title, current.status),
    );
  }, [entries, loadState]);

  useEffect(() => {
    if (form === null || !focusHeadingRef.current) return;
    focusHeadingRef.current = false;
    headingRef.current?.focus();
  }, [form]);

  useEffect(() => {
    mounted.current = true;
    async function initialLoad(): Promise<void> {
      let loaded: ListEntry<T>[] | null = null;
      try {
        loaded = await store.load();
      } catch {
        loaded = null;
      }
      if (!mounted.current) return;
      if (loaded === null) {
        setLoadState("failed");
      } else {
        setEntries(loaded);
        setLoadState("ready");
        const wantedId = openIdRef.current;
        if (typeof wantedId === "string") {
          const found = loaded.find((e) => e.id === wantedId);
          if (found === undefined) {
            setMessage({ kind: "alert", text: SEARCH_MESSAGES.notFound });
          } else {
            focusHeadingRef.current = true;
            openFormRef.current({ mode: "edit", id: found.id }, found.content);
          }
        }
      }
    }
    void initialLoad();
    return () => {
      mounted.current = false;
    };
  }, [store]);

  function openForm(next: FormState, content: T): void {
    setConfirming(null);
    setHistoryOpen(false);
    setMessage(null);
    setErrors({});
    setDraft(content);
    setBaseline(content);
    setForm(next);
  }

  function closeForm(): void {
    setHistoryOpen(false);
    setMessage(null);
    setErrors({});
    setDraft(null);
    setBaseline(null);
    setForm(null);
  }

  function handleSubmit(event: React.FormEvent<HTMLFormElement>): void {
    event.preventDefault();
    if (draft === null) return;
    void saveContent(draft);
  }

  function saveNow(next: T): void {
    if (busy || form === null) return;
    setDraft(next);
    void saveContent(next);
  }

  function failureText(error: unknown): string {
    const custom = saveFailure ? saveFailure(error) : null;
    return custom ?? failureMessage("save", savingOn);
  }

  async function runAutosave(): Promise<void> {
    if (busyRef.current) return;
    const opened = formRef.current;
    if (opened === null || opened.mode !== "edit") return;
    const id = opened.id;
    let waited: { promise: Promise<boolean>; sent: T } | null = null;
    while (inflightRef.current !== null) {
      const pending = inflightRef.current;
      const ok = await pending.promise;
      if (!mounted.current) return;
      waited = ok ? null : pending;
      if (inflightRef.current === pending) break;
    }
    if (busyRef.current) return;
    const current = formRef.current;
    if (current === null || current.mode !== "edit" || current.id !== id) return;
    const latest = draftRef.current;
    const stored = baselineRef.current;
    if (latest === null || stored === null) return;
    if (sameContent(stored, latest)) return;
    if (waited !== null && sameContent(waited.sent, latest)) return;
    const result = check(latest);
    if (!result.ok) {
      setErrors(result.errors);
      return;
    }
    setErrors({});
    setMessage(null);
    const content = result.content;
    let failure: unknown = null;
    const promise = store.update(id, content).then(
      () => true,
      (error: unknown) => {
        failure = error;
        return false;
      },
    );
    const mine = { promise, sent: latest };
    inflightRef.current = mine;
    const ok = await promise;
    if (inflightRef.current === mine) inflightRef.current = null;
    if (!mounted.current) return;
    if (ok) {
      setEntries((cur) => {
        const replaced = cur.map((e) => (e.id === id ? { ...e, content } : e));
        return order ? order(replaced) : replaced;
      });
      const still = formRef.current;
      if (still !== null && still.mode === "edit" && still.id === id) {
        setBaseline(latest);
      }
      setHistoryTick((n) => n + 1);
    } else {
      setMessage({ kind: "alert", text: failureText(failure) });
    }
  }

  async function saveContent(source: T): Promise<void> {
    if (busyRef.current || form === null) return;
    autosaveWait.cancel();
    setErrors({});
    setMessage(null);
    const result = check(source);
    if (!result.ok) {
      setErrors(result.errors);
      return;
    }
    const content = result.content;
    busyRef.current = true;
    setBusy(true);
    setMessage({ kind: "status", text: LIST_MESSAGES.saving });
    try {
      const inflight = inflightRef.current;
      if (inflight !== null) {
        const stored = await inflight.promise;
        if (!mounted.current) return;
        if (stored && sameContent(source, inflight.sent)) {
          setDraft(null);
          setBaseline(null);
          setForm(null);
          setHistoryOpen(false);
          setMessage({ kind: "success", text: LIST_MESSAGES.saved });
          return;
        }
      }
      if (form.mode === "add") {
        const position = newPosition(entries);
        const id = await store.add(content, position);
        if (!mounted.current) return;
        setEntries((cur) => {
          const added = [...cur, { id, position, content }];
          return order ? order(added) : sortEntries(added);
        });
      } else {
        const id = form.id;
        await store.update(id, content);
        if (!mounted.current) return;
        setEntries((cur) => {
          const replaced = cur.map((e) =>
            e.id === id ? { ...e, content } : e,
          );
          return order ? order(replaced) : replaced;
        });
      }
      setDraft(null);
      setBaseline(null);
      setForm(null);
      setHistoryOpen(false);
      setMessage({ kind: "success", text: LIST_MESSAGES.saved });
    } catch (error) {
      if (!mounted.current) return;
      const custom = saveFailure ? saveFailure(error) : null;
      setMessage({
        kind: "alert",
        text: custom ?? failureMessage("save", savingOn),
      });
    } finally {
      busyRef.current = false;
      if (mounted.current) setBusy(false);
    }
  }

  async function handleRestore(versionId: string): Promise<boolean> {
    const opened = formRef.current;
    const section: HistorySection | undefined = searchRef.current?.section;
    if (busyRef.current || opened === null || opened.mode !== "edit") return false;
    if (section === undefined) return false;
    const id = opened.id;
    busyRef.current = true;
    setBusy(true);
    autosaveWait.cancel();
    try {
      while (inflightRef.current !== null) {
        const pending = inflightRef.current;
        await pending.promise;
        if (!mounted.current) return false;
        if (inflightRef.current === pending) break;
      }
      try {
        await restoreVersion(section, id, versionId);
      } catch {
        if (!mounted.current) return false;
        setMessage({ kind: "alert", text: HISTORY_MESSAGES.restoreFailed });
        return false;
      }
      let loaded: ListEntry<T>[] | null = null;
      try {
        loaded = await store.load();
      } catch {
        loaded = null;
      }
      if (!mounted.current) return false;
      const found = loaded === null ? undefined : loaded.find((e) => e.id === id);
      if (loaded === null || found === undefined) {
        setMessage({ kind: "alert", text: HISTORY_MESSAGES.reloadFailed });
        setHistoryTick((n) => n + 1);
        return false;
      }
      setEntries(order ? order(loaded) : loaded);
      setDraft(found.content);
      setBaseline(found.content);
      setErrors({});
      setMessage({ kind: "success", text: HISTORY_MESSAGES.restored });
      setHistoryTick((n) => n + 1);
      return true;
    } finally {
      busyRef.current = false;
      if (mounted.current) setBusy(false);
    }
  }

  async function commitReorder(
    next: ListEntry<T>[],
    movedId: string,
    control: ReorderControl,
  ): Promise<void> {
    if (busyRef.current) return;
    const previous = entries;
    const changes = changedPositions(previous, next);
    if (changes.length === 0) return;
    busyRef.current = true;
    setBusy(true);
    setEntries(next);
    setMessage({ kind: "status", text: LIST_MESSAGES.saving });
    try {
      await store.reorder(changes);
      if (!mounted.current) return;
      setMessage({ kind: "success", text: LIST_MESSAGES.moved });
    } catch {
      if (!mounted.current) return;
      setEntries(previous);
      setMessage({ kind: "alert", text: failureMessage("move", savingOn) });
    } finally {
      busyRef.current = false;
      if (mounted.current) {
        pendingFocus.current = { id: movedId, control };
        setBusy(false);
      }
    }
  }

  function handleMove(id: string, direction: ListMove): void {
    const moved = moveEntry(entries, id, direction);
    if (moved === null) return;
    void commitReorder(moved, id, direction);
  }

  function endDrag(): void {
    dragRef.current = null;
    setDrag(null);
  }

  function handlePointerDown(
    event: React.PointerEvent<HTMLButtonElement>,
    id: string,
  ): void {
    if (busyRef.current || event.button !== 0) return;
    try {
      event.currentTarget.setPointerCapture(event.pointerId);
    } catch {
      return;
    }
    const started = { id, target: entries.findIndex((e) => e.id === id) };
    dragRef.current = started;
    setDrag(started);
  }

  function handlePointerMove(
    event: React.PointerEvent<HTMLButtonElement>,
  ): void {
    const current = dragRef.current;
    if (current === null) return;
    const rows = Array.from(
      document.querySelectorAll<HTMLElement>("tbody [data-entry-id]"),
    ).filter((el) => el.dataset.entryId !== current.id);
    const midpoints = rows.map((el) => {
      const rect = el.getBoundingClientRect();
      return rect.top + rect.height / 2;
    });
    const target = dropIndex(midpoints, event.clientY);
    if (target === current.target) return;
    const updated = { id: current.id, target };
    dragRef.current = updated;
    setDrag(updated);
  }

  function handlePointerUp(): void {
    const current = dragRef.current;
    endDrag();
    if (current === null) return;
    const next = reorderEntry(entries, current.id, current.target);
    if (next === null) return;
    void commitReorder(next, current.id, "handle");
  }

  useEffect(() => {
    const wanted = pendingFocus.current;
    if (wanted === null || busy) return;
    pendingFocus.current = null;
    const row = Array.from(
      document.querySelectorAll<HTMLElement>("[data-entry-id]"),
    ).find((el) => el.dataset.entryId === wanted.id);
    const find = (control: ReorderControl): HTMLButtonElement | null =>
      row?.querySelector<HTMLButtonElement>(
        `[data-reorder-control="${control}"]`,
      ) ?? null;
    const other: ReorderControl = wanted.control === "up" ? "down" : "up";
    const target = find(wanted.control) ?? find(other);
    if (target !== null && !target.disabled) target.focus();
  }, [busy]);

  async function handleConfirmDelete(id: string): Promise<void> {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    setMessage({ kind: "status", text: LIST_MESSAGES.deleting });
    try {
      await store.remove(id);
      if (!mounted.current) return;
      setEntries((cur) => cur.filter((e) => e.id !== id));
      setConfirming(null);
      setMessage({ kind: "success", text: LIST_MESSAGES.deleted });
    } catch {
      if (!mounted.current) return;
      setMessage({ kind: "alert", text: failureMessage("delete", savingOn) });
    } finally {
      busyRef.current = false;
      if (mounted.current) setBusy(false);
    }
  }

  const messageLine =
    message === null ? null : (
      <Notice kind={message.kind} text={message.text} />
    );

  let body: React.JSX.Element;

  const unsaved = form !== null && draft !== null && baseline !== null && !sameContent(baseline, draft);
  const indicator =
    loadState !== "ready" ? null : form !== null && draft !== null && baseline !== null ? saveStateOf(baseline, draft) : "saved";

  useEffect(() => {
    guard.reportDirty(unsaved);
  });
  const { reportDirty } = guard;
  useEffect(() => {
    return () => reportDirty(false);
  }, [reportDirty]);

  if (loadState === "loading") {
    body = (
      <p role="status" style={statusStyle}>
        {LIST_MESSAGES.loading}
      </p>
    );
  } else if (loadState === "failed") {
    body = (
      <p role="alert" style={errorStyle}>
        {LIST_MESSAGES.loadFailed}
      </p>
    );
  } else if (form !== null && draft !== null) {
    body = (
      <>
        <h3
          ref={headingRef}
          tabIndex={-1}
          style={{ margin: 0, color: "var(--foreground)" }}
        >
          {form.mode === "add" ? "Add entry" : "Edit entry"}
        </h3>
        {messageLine}
        {form.mode === "edit" && props.search !== undefined && (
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
            {historyOpen && (
              <div id="entry-history-panel" style={{ minWidth: 0 }}>
                <HistoryPanel
                  section={props.search.section}
                  entryId={form.id}
                  refreshKey={historyTick}
                  unsaved={unsaved}
                  busy={busy}
                  onRestore={handleRestore}
                />
              </div>
            )}
          </>
        )}
        <form
          noValidate
          onSubmit={handleSubmit}
          style={{
            display: "flex",
            flexDirection: "column",
            gap: 16,
            minWidth: 0,
          }}
        >
          <FieldsHost<T>
            render={renderFields}
            fields={{
              value: draft,
              onChange: setDraft,
              errors,
              disabled: busy,
              mode: form.mode,
              saveNow,
            }}
          />
          {!hideFormActions && (
            <div style={rowButtonsStyle}>
              <button type="submit" style={buttonStyle} disabled={busy}>
                Save
              </button>
              <button
                type="button"
                style={buttonStyle}
                disabled={busy}
                onClick={() => guard.confirmLeave(closeForm)}
              >
                Cancel
              </button>
            </div>
          )}
        </form>
      </>
    );
  } else {
    const columns = props.columns;
    const { filter } = props;
    const [first, ...others] = columns;
    const chosenId = entries.length === 0 ? "all" : choiceId;
    const chosen = filter?.choices.find((c) => c.id === chosenId) ?? null;
    const shown = visibleEntries(entries, chosen ? chosen.matches : null);
    const showHandle = movable && shown.length >= 2;
    const dropFeedback = (() => {
      if (drag === null) return null;
      if (reorderEntry(entries, drag.id, drag.target) === null) return null;
      const others = shown.filter((e) => e.id !== drag.id);
      if (drag.target < others.length)
        return { id: others[drag.target].id, side: "before" };
      return { id: others[others.length - 1].id, side: "after" };
    })();
    const pressedStyle: React.CSSProperties = {
      background: "var(--accent-primary-subtle)",
      boxShadow: "inset 3px 0 0 var(--accent-primary)",
    };
    const choiceButtons: { id: string; label: string }[] = filter
      ? [
          { id: "all", label: "All" },
          ...filter.choices.map((c) => ({ id: c.id, label: c.label })),
        ]
      : [];
    body = (
      <div className={styles.cmsEntryList}>
        <div className={styles.toolbar}>
          {filter && entries.length > 0 && (
            <div
              role="group"
              aria-label={filter.label}
              className={styles.filter}
            >
              {choiceButtons.map((choice) => {
                const pressed = chosenId === choice.id;
                return (
                  <button
                    key={choice.id}
                    type="button"
                    aria-pressed={pressed}
                    style={{ ...buttonStyle, ...(pressed ? pressedStyle : {}) }}
                    onClick={() => setChoiceId(choice.id)}
                  >
                    {choice.label}
                  </button>
                );
              })}
            </div>
          )}
          <button
            type="button"
            style={buttonStyle}
            disabled={busy}
            onClick={() => openForm({ mode: "add" }, emptyContent())}
          >
            {addLabel}
          </button>
        </div>
        {messageLine}
        {entries.length === 0 ? (
          <p role="status" style={statusStyle}>
            {emptyText}
          </p>
        ) : shown.length === 0 && chosen !== null ? (
          <>
            <p role="status" style={statusStyle}>
              {chosen.noMatchText}
            </p>
            <div>
              <button
                type="button"
                style={buttonStyle}
                onClick={() => setChoiceId("all")}
              >
                {filter?.showAllLabel}
              </button>
            </div>
          </>
        ) : (
          <table aria-label={listLabel} className={styles.table}>
            <thead>
              <tr>
                <th scope="col">{first.header}</th>
                {others.map((column) => (
                  <th key={column.key} scope="col">
                    {column.header}
                  </th>
                ))}
                <th scope="col">{LIST_MESSAGES.actions}</th>
              </tr>
            </thead>
            <tbody>
              {shown.map((entry, index) => (
                <tr
                  key={entry.id}
                  data-entry-id={entry.id}
                  data-dragging={
                    drag !== null && drag.id === entry.id ? "true" : undefined
                  }
                  data-drop={
                    dropFeedback !== null && dropFeedback.id === entry.id
                      ? dropFeedback.side
                      : undefined
                  }
                >
                  <th scope="row">{first.render(entry.content)}</th>
                  {others.map((column) => (
                    <td key={column.key} data-label={column.header}>
                      {column.render(entry.content)}
                    </td>
                  ))}
                  <td className={styles.actions}>
                    <div className={styles.actionButtons}>
                      {showHandle && (
                        <button
                          type="button"
                          tabIndex={-1}
                          title="Drag to reorder"
                          aria-label={dragHandleLabel(label(entry.content))}
                          data-reorder-control="handle"
                          className={styles.dragHandle}
                          style={handleStyle}
                          disabled={busy}
                          onPointerDown={(event) =>
                            handlePointerDown(event, entry.id)
                          }
                          onPointerMove={handlePointerMove}
                          onPointerUp={handlePointerUp}
                          onPointerCancel={endDrag}
                          onLostPointerCapture={endDrag}
                        >
                          <GripVertical aria-hidden />
                        </button>
                      )}
                      <button
                        type="button"
                        style={buttonStyle}
                        disabled={busy}
                        onClick={() =>
                          openForm(
                            { mode: "edit", id: entry.id },
                            entry.content,
                          )
                        }
                      >
                        Edit
                      </button>
                      {movable && index > 0 && (
                        <button
                          type="button"
                          style={buttonStyle}
                          disabled={busy}
                          data-reorder-control="up"
                          onClick={() => handleMove(entry.id, "up")}
                        >
                          Move up
                        </button>
                      )}
                      {movable && index < shown.length - 1 && (
                        <button
                          type="button"
                          style={buttonStyle}
                          disabled={busy}
                          data-reorder-control="down"
                          onClick={() => handleMove(entry.id, "down")}
                        >
                          Move down
                        </button>
                      )}
                      <button
                        type="button"
                        style={buttonStyle}
                        disabled={busy || confirming === entry.id}
                        onClick={() => setConfirming(entry.id)}
                      >
                        Delete
                      </button>
                    </div>
                    {confirming === entry.id && (
                      <div
                        role="group"
                        aria-label="Confirm delete"
                        className={styles.confirm}
                      >
                        <p>
                          {props.deleteText
                            ? props.deleteText(entry.content)
                            : deleteQuestion(label(entry.content))}
                        </p>
                        <div className={styles.actionButtons}>
                          <button
                            type="button"
                            style={buttonStyle}
                            disabled={busy}
                            onClick={() => void handleConfirmDelete(entry.id)}
                          >
                            {LIST_MESSAGES.confirmDelete}
                          </button>
                          <button
                            type="button"
                            style={buttonStyle}
                            disabled={busy}
                            onClick={() => setConfirming(null)}
                          >
                            {LIST_MESSAGES.cancel}
                          </button>
                        </div>
                      </div>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    );
  }

  return (
    <section
      aria-label={`${heading} editor`}
      style={{ display: "flex", flexDirection: "column", gap: 16, minWidth: 0 }}
    >
      <EditorHeading heading={heading} state={indicator} />
      {body}
    </section>
  );
}
