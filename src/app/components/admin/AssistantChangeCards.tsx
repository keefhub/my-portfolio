"use client";

import type { LinkRow, TaskDeletion, TaskEdit, TaskState } from "@/lib/admin/assistantEdit";
import { formatDay } from "@/lib/admin/calendar";
import { REPEAT_LABELS } from "@/lib/admin/taskRepeat";
import { tagKey } from "@/lib/admin/taskTags";
import { PRIORITY_LABELS } from "@/lib/admin/tasks";
import styles from "./panel.module.css";

type EditState = "pending" | "saved" | "rejected" | "partial" | "stale";
type DeleteState = "pending" | "deleted" | "cancelled" | "stale";

const EDIT_STATE_TEXT: Record<Exclude<EditState, "pending">, string> = {
  saved: "Saved",
  rejected: "Rejected",
  partial: "Partly saved",
  stale: "Out of date",
};

const DELETE_STATE_TEXT: Record<Exclude<DeleteState, "pending">, string> = {
  deleted: "Deleted",
  cancelled: "Cancelled",
  stale: "Out of date",
};

function linkText(link: LinkRow): string {
  return `${link.kind === "note" ? "Note" : "Post"}: ${link.title}`;
}

type Field = { label: string; before: string; after: string; changed: boolean };

function sameList<T>(a: T[], b: T[], same: (x: T, y: T) => boolean): boolean {
  return a.length === b.length && a.every((item, index) => same(item, b[index]));
}

function sameLink(a: LinkRow, b: LinkRow): boolean {
  return a.kind === b.kind && a.targetId === b.targetId && a.title === b.title;
}

function fields(edit: TaskEdit): Field[] {
  const { before, after, newTags } = edit;
  const orEmpty = (text: string): string => (text === "" ? "empty" : text);
  const day = (value: string | null): string => (value === null ? "none" : formatDay(value));
  const points = (value: number | null): string => (value === null ? "none" : String(value));
  const tags = (state: TaskState, marked: boolean): string => {
    if (state.tags.length === 0) return "none";
    return state.tags
      .map((name) => (marked && newTags.some((fresh) => fresh.trim().toLowerCase() === name.trim().toLowerCase()) ? `${name} (new)` : name))
      .join(", ");
  };
  const checklist = (state: TaskState): string => (state.checklist.length === 0 ? "empty" : state.checklist.join("; "));
  const links = (state: TaskState): string => (state.links.length === 0 ? "none" : state.links.map(linkText).join("; "));
  return [
    { label: "Title", before: before.title, after: after.title, changed: before.title !== after.title },
    { label: "Description", before: orEmpty(before.description), after: orEmpty(after.description), changed: before.description !== after.description },
    { label: "Priority", before: PRIORITY_LABELS[before.priority], after: PRIORITY_LABELS[after.priority], changed: before.priority !== after.priority },
    { label: "Due date", before: day(before.dueDate), after: day(after.dueDate), changed: before.dueDate !== after.dueDate },
    { label: "Points", before: points(before.points), after: points(after.points), changed: before.points !== after.points },
    {
      label: "Tags",
      before: tags(before, false),
      after: tags(after, true),
      changed: !sameList(before.tags, after.tags, (x, y) => tagKey(x) === tagKey(y)),
    },
    {
      label: "Checklist",
      before: checklist(before),
      after: checklist(after),
      changed: !sameList(before.checklist, after.checklist, (x, y) => x === y),
    },
    { label: "Sprint", before: before.sprint ?? "none", after: after.sprint ?? "none", changed: before.sprint !== after.sprint },
    { label: "Links", before: links(before), after: links(after), changed: !sameList(before.links, after.links, sameLink) },
    { label: "Repeats", before: REPEAT_LABELS[before.repeats], after: REPEAT_LABELS[after.repeats], changed: before.repeats !== after.repeats },
  ];
}

export function EditCard(props: {
  edit: TaskEdit;
  state: EditState;
  busy: boolean;
  onApprove(): void;
  onReject(): void;
}): React.JSX.Element {
  const { edit, state, busy, onApprove, onReject } = props;
  const settled = state !== "pending";
  return (
    <div role="group" aria-label="Proposed change" className={styles.assistantChangeCard}>
      <p className={styles.assistantCardTitle}>{`Change to the task "${edit.before.title}"`}</p>
      {fields(edit).map((field) => (
        <div key={field.label} role="group" aria-label={field.label} className={styles.assistantField}>
          {!field.changed ? (
            <p className={styles.assistantFieldLine}>{`Unchanged: ${field.before}`}</p>
          ) : (
            <>
              <p className={styles.assistantFieldLine}>{`Before: ${field.before}`}</p>
              <p className={styles.assistantFieldLine}>{`After: ${field.after}`}</p>
            </>
          )}
        </div>
      ))}
      {settled && <p className={styles.text}>{EDIT_STATE_TEXT[state]}</p>}
      <div className={styles.assistantActions}>
        <button type="button" className={styles.cardButton} disabled={busy || settled} onClick={onApprove}>
          Approve
        </button>
        <button type="button" className={styles.cardButton} disabled={busy || settled} onClick={onReject}>
          Reject
        </button>
      </div>
    </div>
  );
}

export function DeleteCard(props: {
  deletion: TaskDeletion;
  state: DeleteState;
  busy: boolean;
  onConfirm(): void;
  onCancel(): void;
}): React.JSX.Element {
  const { deletion, state, busy, onConfirm, onCancel } = props;
  const settled = state !== "pending";
  const { before } = deletion;
  const rows: Array<{ label: string; value: string }> = [
    { label: "Due date", value: before.dueDate === null ? "none" : formatDay(before.dueDate) },
    { label: "Priority", value: PRIORITY_LABELS[before.priority] },
    { label: "Column", value: deletion.columnName },
  ];
  return (
    <div role="group" aria-label="Proposed deletion" className={styles.assistantChangeCard}>
      <p className={styles.assistantCardTitle}>{`Delete the task "${before.title}"`}</p>
      <dl className={styles.assistantRows}>
        {rows.map((row) => (
          <div key={row.label} className={styles.assistantRow}>
            <dt>{row.label}</dt>
            <dd>{row.value}</dd>
          </div>
        ))}
      </dl>
      {settled && <p className={styles.text}>{DELETE_STATE_TEXT[state]}</p>}
      <div className={styles.assistantActions}>
        <button type="button" className={styles.cardButton} disabled={busy || settled} onClick={onConfirm}>
          Confirm delete
        </button>
        <button type="button" className={styles.cardButton} disabled={busy || settled} onClick={onCancel}>
          Cancel
        </button>
      </div>
    </div>
  );
}
