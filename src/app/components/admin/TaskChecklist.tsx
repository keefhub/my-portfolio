"use client";

import { useEffect, useId, useRef, useState } from "react";
import {
  CHECKLIST_ITEM_LIMIT,
  CHECKLIST_MESSAGES,
  checkItemText,
  checklistCount,
  checklistCountText,
  checklistProblemMessage,
  checklistRemoveQuestion,
  type ChecklistItem,
} from "@/lib/admin/taskChecklist";
import { LIST_MESSAGES } from "@/lib/admin/list";
import { buttonStyle, inputStyle, labelStyle } from "./formParts";
import { bindNode } from "./bindNode";
import type { Outcome } from "./useLockedAction";
import styles from "./taskBoard.module.css";

type Props = {
  items: ChecklistItem[];
  busy: boolean;
  onAdd: (text: string) => Promise<Outcome>;
  onSetDone: (id: string, done: boolean) => Promise<Outcome>;
  onChangeText: (id: string, text: string) => Promise<Outcome>;
  onRemove: (id: string) => Promise<Outcome>;
};

// The control to focus once an action has settled; resolved when the effect runs, so an
// item whose text just changed is found by its id in the new render.
type FocusTarget =
  | { kind: "add" }
  | { kind: "check"; id: string }
  | { kind: "edit"; id: string }
  | { kind: "remove"; id: string }
  | { kind: "editField" }
  | { kind: "confirmCancel" };

export default function TaskChecklist(props: Props): React.JSX.Element {
  const { items, busy, onAdd, onSetDone, onChangeText, onRemove } = props;
  const headingId = useId();
  const [addText, setAddText] = useState("");
  const [editing, setEditing] = useState<{ id: string; text: string } | null>(null);
  const [removing, setRemoving] = useState<string | null>(null);
  const [alertText, setAlertText] = useState<string | null>(null);

  const targetRef = useRef<FocusTarget | null>(null);
  const addRef = useRef<HTMLInputElement | null>(null);
  const editFieldRef = useRef<HTMLInputElement | null>(null);
  const confirmCancelRef = useRef<HTMLButtonElement | null>(null);
  const [checkNodes] = useState(() => new Map<string, HTMLInputElement>());
  const [editNodes] = useState(() => new Map<string, HTMLButtonElement>());
  const [removeNodes] = useState(() => new Map<string, HTMLButtonElement>());

  useEffect(() => {
    const target = targetRef.current;
    if (target === null || busy) return;
    let element: HTMLElement | null | undefined = null;
    switch (target.kind) {
      case "add":
        element = addRef.current;
        break;
      case "check":
        element = checkNodes.get(target.id);
        break;
      case "edit":
        element = editNodes.get(target.id);
        break;
      case "remove":
        element = removeNodes.get(target.id);
        break;
      case "editField":
        element = editFieldRef.current;
        break;
      case "confirmCancel":
        element = confirmCancelRef.current;
        break;
    }
    targetRef.current = null;
    element?.focus();
  });

  const count = checklistCount(items);
  const removingItem = removing === null ? undefined : items.find((item) => item.id === removing);
  const removeOpen = removingItem !== undefined;

  async function submitAdd(event: React.FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    if (busy) return;
    setAlertText(null);
    const checked = checkItemText(addText);
    if (!checked.ok) {
      setAlertText(checklistProblemMessage(checked.problem));
      return;
    }
    if (items.length >= CHECKLIST_ITEM_LIMIT) {
      setAlertText(checklistProblemMessage("too-many"));
      return;
    }
    targetRef.current = { kind: "add" };
    const result = await onAdd(checked.text);
    if (result.ok) setAddText("");
    else setAlertText(result.message);
  }

  async function tick(id: string, done: boolean): Promise<void> {
    if (busy) return;
    setAlertText(null);
    targetRef.current = { kind: "check", id };
    const result = await onSetDone(id, done);
    if (!result.ok) setAlertText(result.message);
  }

  function openEdit(item: ChecklistItem): void {
    if (busy) return;
    setAlertText(null);
    setRemoving(null);
    setEditing({ id: item.id, text: item.text });
    targetRef.current = { kind: "editField" };
  }

  function cancelEdit(id: string): void {
    if (busy) return;
    setAlertText(null);
    setEditing(null);
    targetRef.current = { kind: "edit", id };
  }

  async function submitEdit(event: React.FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    if (busy || editing === null) return;
    setAlertText(null);
    const checked = checkItemText(editing.text);
    if (!checked.ok) {
      setAlertText(checklistProblemMessage(checked.problem));
      return;
    }
    const id = editing.id;
    targetRef.current = { kind: "edit", id };
    const result = await onChangeText(id, checked.text);
    if (result.ok) setEditing(null);
    else setAlertText(result.message);
  }

  function openRemove(item: ChecklistItem): void {
    if (busy) return;
    setAlertText(null);
    setEditing(null);
    setRemoving(item.id);
    targetRef.current = { kind: "confirmCancel" };
  }

  function cancelRemove(id: string): void {
    if (busy) return;
    setAlertText(null);
    setRemoving(null);
    targetRef.current = { kind: "remove", id };
  }

  async function confirmRemove(id: string): Promise<void> {
    if (busy) return;
    setAlertText(null);
    targetRef.current = { kind: "add" };
    const result = await onRemove(id);
    if (result.ok) {
      setRemoving(null);
    } else {
      targetRef.current = { kind: "confirmCancel" };
      setAlertText(result.message);
    }
  }

  function renderItem(item: ChecklistItem): React.JSX.Element {
    if (editing !== null && editing.id === item.id) {
      return (
        <li key={item.id} className={styles.checklistItem}>
          <form aria-label="Change item" noValidate className={styles.checklistForm} onSubmit={submitEdit}>
            <label style={labelStyle}>
              Item text
              <input
                ref={editFieldRef}
                type="text"
                style={inputStyle}
                value={editing.text}
                onChange={(event) => setEditing({ id: item.id, text: event.target.value })}
              />
            </label>
            <div className={styles.checklistButtons}>
              <button type="submit" style={buttonStyle} disabled={busy}>
                Save item
              </button>
              <button type="button" style={buttonStyle} onClick={() => cancelEdit(item.id)}>
                {LIST_MESSAGES.cancel}
              </button>
            </div>
          </form>
        </li>
      );
    }
    return (
      <li key={item.id} className={styles.checklistItem}>
        <div className={styles.checklistRow}>
          <label className={styles.checklistLabel}>
            <input
              ref={bindNode(checkNodes, item.id)}
              type="checkbox"
              className={styles.checklistBox}
              checked={item.done}
              disabled={busy}
              onChange={(event) => void tick(item.id, event.target.checked)}
            />
            <span className={styles.checklistText}>{item.text}</span>
          </label>
          <button
            ref={bindNode(editNodes, item.id)}
            type="button"
            style={buttonStyle}
            aria-label={`Edit item ${item.text}`}
            disabled={busy}
            onClick={() => openEdit(item)}
          >
            Edit
          </button>
          <button
            ref={bindNode(removeNodes, item.id)}
            type="button"
            style={buttonStyle}
            aria-label={`Remove item ${item.text}`}
            disabled={busy}
            onClick={() => openRemove(item)}
          >
            Remove
          </button>
        </div>
        {removingItem !== undefined && removingItem.id === item.id ? (
          <div
            role="group"
            aria-label="Confirm item remove"
            className={styles.confirm}
            onKeyDown={(event) => {
              if (event.key === "Escape" && !busy) {
                event.stopPropagation();
                cancelRemove(item.id);
              }
            }}
          >
            <p className={styles.question}>{checklistRemoveQuestion(item.text)}</p>
            {alertText !== null ? (
              <p role="alert" className={styles.checklistAlert}>
                {alertText}
              </p>
            ) : null}
            <div className={styles.checklistButtons}>
              <button
                ref={confirmCancelRef}
                type="button"
                style={buttonStyle}
                disabled={busy}
                onClick={() => cancelRemove(item.id)}
              >
                {LIST_MESSAGES.cancel}
              </button>
              <button type="button" style={buttonStyle} disabled={busy} onClick={() => void confirmRemove(item.id)}>
                Confirm remove item
              </button>
            </div>
          </div>
        ) : null}
      </li>
    );
  }

  return (
    <div role="group" aria-labelledby={headingId} className={styles.checklist}>
      <p id={headingId} className={styles.sectionTitle}>
        Checklist
      </p>
      {items.length > 0 ? (
        <div className={styles.progressRow}>
          <div className={styles.progress} aria-hidden="true">
            <span style={{ width: `${count.total === 0 ? 0 : Math.round((count.done / count.total) * 100)}%` }} />
          </div>
          <p aria-live="polite" className={styles.progressText}>
            {checklistCountText(count)}
          </p>
        </div>
      ) : null}
      {items.length === 0 ? (
        <p className={styles.detailText}>{CHECKLIST_MESSAGES.empty}</p>
      ) : (
        <ul aria-label="Checklist items" className={styles.checklistList}>
          {items.map(renderItem)}
        </ul>
      )}
      {alertText !== null && !removeOpen ? (
        <p role="alert" className={styles.checklistAlert}>
          {alertText}
        </p>
      ) : null}
      <form aria-label="Add checklist item" noValidate className={styles.checklistForm} onSubmit={submitAdd}>
        <label style={labelStyle}>
          New checklist item
          <input
            ref={addRef}
            type="text"
            style={inputStyle}
            value={addText}
            onChange={(event) => setAddText(event.target.value)}
          />
        </label>
        <div className={styles.checklistButtons}>
          <button type="submit" style={buttonStyle} disabled={busy}>
            Add item
          </button>
        </div>
      </form>
    </div>
  );
}
