"use client";

import { useEffect, useRef, useState } from "react";
import {
  LIST_MESSAGES,
  changedPositions,
  deleteQuestion,
  failureMessage,
  moveEntry,
  sortEntries,
  topPosition,
  type FieldErrors,
  type ListCheck,
  type ListEntry,
  type ListMove,
  type ListStore,
} from "@/lib/admin/list";
import { Notice, buttonStyle, errorStyle, statusStyle, type NoticeKind } from "./formParts";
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
  columns?: readonly ListColumn<T>[];
  rowDetails?: (content: T) => React.ReactNode;
  deleteText?: (content: T) => string;
  movable?: boolean;
  order?: (entries: readonly ListEntry<T>[]) => ListEntry<T>[];
  saveFailure?: (error: unknown) => string | null;
  hideFormActions?: boolean;
};

type LoadState = "loading" | "failed" | "ready";
type Message = { kind: NoticeKind; text: string } | null;
type FormState = { mode: "add" } | { mode: "edit"; id: string };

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

export default function ListEditor<T>(props: ListEditorProps<T>): React.JSX.Element {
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
  const [errors, setErrors] = useState<FieldErrors>({});
  const [message, setMessage] = useState<Message>(null);
  const [confirming, setConfirming] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const mounted = useRef(true);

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
      }
    }
    void initialLoad();
    return () => {
      mounted.current = false;
    };
  }, [store]);

  function openForm(next: FormState, content: T): void {
    setConfirming(null);
    setMessage(null);
    setErrors({});
    setDraft(content);
    setForm(next);
  }

  function closeForm(): void {
    setMessage(null);
    setErrors({});
    setDraft(null);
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

  async function saveContent(source: T): Promise<void> {
    if (busyRef.current || form === null) return;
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
          const replaced = cur.map((e) => (e.id === id ? { ...e, content } : e));
          return order ? order(replaced) : replaced;
        });
      }
      setDraft(null);
      setForm(null);
      setMessage({ kind: "success", text: LIST_MESSAGES.saved });
    } catch (error) {
      if (!mounted.current) return;
      const custom = saveFailure ? saveFailure(error) : null;
      setMessage({ kind: "alert", text: custom ?? failureMessage("save", savingOn) });
    } finally {
      busyRef.current = false;
      if (mounted.current) setBusy(false);
    }
  }

  async function handleMove(id: string, direction: ListMove): Promise<void> {
    if (busyRef.current) return;
    const moved = moveEntry(entries, id, direction);
    if (moved === null) return;
    busyRef.current = true;
    setBusy(true);
    setMessage({ kind: "status", text: LIST_MESSAGES.saving });
    try {
      await store.reorder(changedPositions(entries, moved));
      if (!mounted.current) return;
      setEntries(moved);
      setMessage({ kind: "success", text: LIST_MESSAGES.moved });
    } catch {
      if (!mounted.current) return;
      setMessage({ kind: "alert", text: failureMessage("move", savingOn) });
    } finally {
      busyRef.current = false;
      if (mounted.current) setBusy(false);
    }
  }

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

  const messageLine = message === null ? null : <Notice kind={message.kind} text={message.text} />;

  let body: React.JSX.Element;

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
        <h3 style={{ margin: 0, color: "var(--foreground)" }}>
          {form.mode === "add" ? "Add entry" : "Edit entry"}
        </h3>
        {messageLine}
        <form
          noValidate
          onSubmit={handleSubmit}
          style={{ display: "flex", flexDirection: "column", gap: 16, minWidth: 0 }}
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
              <button type="button" style={buttonStyle} disabled={busy} onClick={closeForm}>
                Cancel
              </button>
            </div>
          )}
        </form>
      </>
    );
  } else {
    const columns: readonly ListColumn<T>[] = props.columns ?? [
      {
        key: "entry",
        header: "Entry",
        render: (content: T) => (
          <>
            <span>{label(content)}</span>
            {props.rowDetails ? props.rowDetails(content) : null}
          </>
        ),
      },
    ];
    const [first, ...others] = columns;
    body = (
      <div className={styles.cmsEntryList}>
        <div className={styles.toolbar}>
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
              {entries.map((entry, index) => (
                <tr key={entry.id}>
                  <th scope="row">{first.render(entry.content)}</th>
                  {others.map((column) => (
                    <td key={column.key} data-label={column.header}>
                      {column.render(entry.content)}
                    </td>
                  ))}
                  <td className={styles.actions}>
                    <div className={styles.actionButtons}>
                      <button
                        type="button"
                        style={buttonStyle}
                        disabled={busy}
                        onClick={() => openForm({ mode: "edit", id: entry.id }, entry.content)}
                      >
                        Edit
                      </button>
                      {movable && index > 0 && (
                        <button
                          type="button"
                          style={buttonStyle}
                          disabled={busy}
                          onClick={() => void handleMove(entry.id, "up")}
                        >
                          Move up
                        </button>
                      )}
                      {movable && index < entries.length - 1 && (
                        <button
                          type="button"
                          style={buttonStyle}
                          disabled={busy}
                          onClick={() => void handleMove(entry.id, "down")}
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
                      <div role="group" aria-label="Confirm delete" className={styles.confirm}>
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
      <h2 style={{ margin: 0, color: "var(--foreground)" }}>{heading}</h2>
      {body}
    </section>
  );
}
