"use client";

import type { AddResult, DeleteResult, EditResult } from "@/lib/admin/assistantApproveCore";
import type { LinkRow, TaskDeletion, TaskEdit, TaskState } from "@/lib/admin/assistantTaskState";
import type { ReplyMarks } from "@/lib/admin/assistantWorkedOut";
import { formatDay } from "@/lib/admin/calendar";
import { REPEAT_LABELS } from "@/lib/admin/taskRepeat";
import { tagKey } from "@/lib/admin/taskTags";
import { PRIORITY_LABELS } from "@/lib/admin/tasks";
import type { TaskPriority } from "@/lib/admin/tasks";
import { Changed, Field, Rows, changeOutcome, markOf } from "./AssistantCardParts";
import type { ChangeCardSpec } from "./AssistantCardParts";
import styles from "./panel.module.css";

// What the chat saves a task with; the cards never import the approve modules (the chat passes them in).

function linkText(link: LinkRow): string {
  return `${link.kind === "note" ? "Note" : "Post"}: ${link.title}`;
}

// key is the row's name in the reply's marks and suggestions.
type FieldRow = { key: string; label: string; before: string; after: string; changed: boolean };

function sameList<T>(a: T[], b: T[], same: (x: T, y: T) => boolean): boolean {
  return a.length === b.length && a.every((item, index) => same(item, b[index]));
}

function sameLink(a: LinkRow, b: LinkRow): boolean {
  return a.kind === b.kind && a.targetId === b.targetId && a.title === b.title;
}

function fields(edit: TaskEdit): FieldRow[] {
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
    { key: "title", label: "Title", before: before.title, after: after.title, changed: before.title !== after.title },
    { key: "description", label: "Description", before: orEmpty(before.description), after: orEmpty(after.description), changed: before.description !== after.description },
    { key: "priority", label: "Priority", before: PRIORITY_LABELS[before.priority], after: PRIORITY_LABELS[after.priority], changed: before.priority !== after.priority },
    { key: "dueDate", label: "Due date", before: day(before.dueDate), after: day(after.dueDate), changed: before.dueDate !== after.dueDate },
    { key: "points", label: "Points", before: points(before.points), after: points(after.points), changed: before.points !== after.points },
    {
      key: "tags",
      label: "Tags",
      before: tags(before, false),
      after: tags(after, true),
      changed: !sameList(before.tags, after.tags, (x, y) => tagKey(x) === tagKey(y)),
    },
    {
      key: "checklist",
      label: "Checklist",
      before: checklist(before),
      after: checklist(after),
      changed: !sameList(before.checklist, after.checklist, (x, y) => x === y),
    },
    { key: "sprint", label: "Sprint", before: before.sprint ?? "none", after: after.sprint ?? "none", changed: before.sprint !== after.sprint },
    { key: "links", label: "Links", before: links(before), after: links(after), changed: !sameList(before.links, after.links, sameLink) },
    { key: "repeats", label: "Repeats", before: REPEAT_LABELS[before.repeats], after: REPEAT_LABELS[after.repeats], changed: before.repeats !== after.repeats },
  ];
}

type ProposalView = {
  title: string;
  description: string;
  priority: TaskPriority | null;
  points: number | null;
  dueDate: string | null;
  tags: Array<{ name: string; isNew: boolean }>;
  checklist: string[];
  suggested?: string[];
};

export function proposalSpec(
  proposal: ProposalView,
  more: boolean,
  save: (proposal: ProposalView) => Promise<AddResult>,
  messages: { added: string; partial: string; notSaved: string; more: string },
  marks?: ReplyMarks,
): ChangeCardSpec {
  const rows: Array<{ label: string; value: React.ReactNode; suggested?: boolean; worked?: string[] }> = [];
  const marked = (key: string): { suggested: boolean; worked: string[] } => ({
    suggested: proposal.suggested?.includes(key) === true,
    worked: markOf(marks, key),
  });
  // The card's heading is the title; it has a row of its own only when there is something to say about it.
  const title = marked("title");
  if (title.suggested || title.worked.length > 0) rows.push({ label: "Title", value: proposal.title, ...title });
  if (proposal.dueDate !== null) rows.push({ label: "Due date", value: formatDay(proposal.dueDate), ...marked("dueDate") });
  if (proposal.priority !== null) rows.push({ label: "Priority", value: PRIORITY_LABELS[proposal.priority], ...marked("priority") });
  if (proposal.points !== null) rows.push({ label: "Points", value: String(proposal.points), ...marked("points") });
  if (proposal.tags.length > 0) {
    rows.push({ label: "Tags", value: proposal.tags.map((tag) => (tag.isNew ? `${tag.name} (new)` : tag.name)).join(", "), ...marked("tags") });
  }
  if (proposal.description !== "") rows.push({ label: "Description", value: proposal.description, ...marked("description") });
  if (proposal.checklist.length > 0) {
    rows.push({
      label: "Checklist",
      ...marked("checklist"),
      value: (
        <ul className={styles.assistantChecklist}>
          {proposal.checklist.map((item, index) => (
            <li key={index}>
              <label>
                <input type="checkbox" disabled checked={false} readOnly /> {item}
              </label>
            </li>
          ))}
        </ul>
      ),
    });
  }

  return {
    label: "Proposed task",
    title: proposal.title,
    note: more ? messages.more : null,
    task: true,
    body: rows.length > 0 && <Rows rows={rows} />,
    // Rejecting a proposal says nothing in the chat.
    declined: { state: "rejected" },
    approve: async () => {
      const result = await save(proposal);
      if (result.ok) return { state: "added", say: messages.added };
      if (result.kind === "partial") return { state: "incomplete", say: messages.partial };
      return { say: messages.notSaved };
    },
  };
}

export function taskEditSpec(
  edit: TaskEdit,
  save: (edit: TaskEdit) => Promise<EditResult>,
  messages: { saved: string; partial: string; changed: string; gone: string; notSaved: string; rejected: string },
  marks?: ReplyMarks,
): ChangeCardSpec {
  return {
    label: "Proposed change",
    title: `Change to the task "${edit.before.title}"`,
    body: fields(edit).map((field) => (
      <Field key={field.label} name={field.label}>
        <Changed
          before={field.before}
          after={field.after}
          changed={field.changed}
          suggested={edit.suggested?.includes(field.key) === true}
          worked={markOf(marks, field.key)}
        />
      </Field>
    )),
    declined: { state: "rejected", say: messages.rejected },
    approve: async () => {
      const result = await save(edit);
      if (!result.ok && result.kind === "partial") return { state: "partial", say: messages.partial };
      return changeOutcome(result, "saved", { done: messages.saved, changed: messages.changed, gone: messages.gone, failed: messages.notSaved });
    },
  };
}

export function taskDeleteSpec(
  deletion: TaskDeletion,
  confirm: (deletion: TaskDeletion) => Promise<DeleteResult>,
  messages: { deleted: string; changedDelete: string; goneDelete: string; notDeleted: string; cancelled: string },
): ChangeCardSpec {
  const { before } = deletion;
  return {
    label: "Proposed deletion",
    title: `Delete the task "${before.title}"`,
    body: (
      <Rows
        rows={[
          { label: "Due date", value: before.dueDate === null ? "none" : formatDay(before.dueDate) },
          { label: "Priority", value: PRIORITY_LABELS[before.priority] },
          { label: "Column", value: deletion.columnName },
        ]}
      />
    ),
    labels: { first: "Confirm delete", second: "Cancel" },
    declined: { state: "cancelled", say: messages.cancelled },
    approve: async () =>
      changeOutcome(await confirm(deletion), "deleted", {
        done: messages.deleted,
        changed: messages.changedDelete,
        gone: messages.goneDelete,
        failed: messages.notDeleted,
      }),
  };
}
