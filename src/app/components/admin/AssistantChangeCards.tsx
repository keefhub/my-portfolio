"use client";

import type { AddResult, DeleteResult, EditResult } from "@/lib/admin/assistantApproveCore";
import type { LinkRow, TaskDeletion, TaskEdit, TaskState } from "@/lib/admin/assistantTaskState";
import { formatDay } from "@/lib/admin/calendar";
import { REPEAT_LABELS } from "@/lib/admin/taskRepeat";
import { tagKey } from "@/lib/admin/taskTags";
import { PRIORITY_LABELS } from "@/lib/admin/tasks";
import type { TaskPriority } from "@/lib/admin/tasks";
import { Buttons, Card, Changed, Field, Rows, Settled, changeOutcome, useApprovalCard } from "./AssistantCardParts";
import type { CardContext } from "./AssistantCardParts";
import styles from "./panel.module.css";

// What the chat saves a task with; the cards never import the approve modules (the chat passes them in).

function linkText(link: LinkRow): string {
  return `${link.kind === "note" ? "Note" : "Post"}: ${link.title}`;
}

type FieldRow = { label: string; before: string; after: string; changed: boolean };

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

type ProposalView = {
  title: string;
  description: string;
  priority: TaskPriority | null;
  points: number | null;
  dueDate: string | null;
  tags: Array<{ name: string; isNew: boolean }>;
  checklist: string[];
};

export function ProposalCard(
  props: CardContext & {
    proposal: ProposalView;
    save(proposal: ProposalView): Promise<AddResult>;
    messages: { added: string; partial: string; notSaved: string };
  },
): React.JSX.Element {
  const { proposal, save, messages, ...context } = props;
  const card = useApprovalCard(context);
  const rows: Array<{ label: string; value: React.ReactNode }> = [];
  if (proposal.dueDate !== null) rows.push({ label: "Due date", value: formatDay(proposal.dueDate) });
  if (proposal.priority !== null) rows.push({ label: "Priority", value: PRIORITY_LABELS[proposal.priority] });
  if (proposal.points !== null) rows.push({ label: "Points", value: String(proposal.points) });
  if (proposal.tags.length > 0) {
    rows.push({ label: "Tags", value: proposal.tags.map((tag) => (tag.isNew ? `${tag.name} (new)` : tag.name)).join(", ") });
  }
  if (proposal.description !== "") rows.push({ label: "Description", value: proposal.description });
  if (proposal.checklist.length > 0) {
    rows.push({
      label: "Checklist",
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

  const approve = (): Promise<void> =>
    card.approve(async () => {
      const result = await save(proposal);
      if (result.ok) return { state: "added", say: messages.added };
      if (result.kind === "partial") return { state: "incomplete", say: messages.partial };
      return { say: messages.notSaved };
    });

  return (
    <Card label="Proposed task" title={proposal.title} task>
      {rows.length > 0 && <Rows rows={rows} />}
      <Settled state={card.state} />
      <Buttons disabled={card.disabled} onFirst={() => void approve()} onSecond={() => card.settle("rejected")} />
    </Card>
  );
}

export function EditCard(
  props: CardContext & {
    edit: TaskEdit;
    save(edit: TaskEdit): Promise<EditResult>;
    messages: { saved: string; partial: string; changed: string; gone: string; notSaved: string; rejected: string };
  },
): React.JSX.Element {
  const { edit, save, messages, ...context } = props;
  const card = useApprovalCard(context);

  const approve = (): Promise<void> =>
    card.approve(async () => {
      const result = await save(edit);
      if (!result.ok && result.kind === "partial") return { state: "partial", say: messages.partial };
      return changeOutcome(result, "saved", { done: messages.saved, changed: messages.changed, gone: messages.gone, failed: messages.notSaved });
    });

  return (
    <Card label="Proposed change" title={`Change to the task "${edit.before.title}"`}>
      {fields(edit).map((field) => (
        <Field key={field.label} name={field.label}>
          <Changed before={field.before} after={field.after} changed={field.changed} />
        </Field>
      ))}
      <Settled state={card.state} />
      <Buttons disabled={card.disabled} onFirst={() => void approve()} onSecond={() => card.settle("rejected", messages.rejected)} />
    </Card>
  );
}

export function DeleteCard(
  props: CardContext & {
    deletion: TaskDeletion;
    confirm(deletion: TaskDeletion): Promise<DeleteResult>;
    messages: { deleted: string; changedDelete: string; goneDelete: string; notDeleted: string; cancelled: string };
  },
): React.JSX.Element {
  const { deletion, confirm, messages, ...context } = props;
  const card = useApprovalCard(context);
  const { before } = deletion;

  const run = (): Promise<void> =>
    card.approve(async () =>
      changeOutcome(await confirm(deletion), "deleted", {
        done: messages.deleted,
        changed: messages.changedDelete,
        gone: messages.goneDelete,
        failed: messages.notDeleted,
      }),
    );

  return (
    <Card label="Proposed deletion" title={`Delete the task "${before.title}"`}>
      <Rows
        rows={[
          { label: "Due date", value: before.dueDate === null ? "none" : formatDay(before.dueDate) },
          { label: "Priority", value: PRIORITY_LABELS[before.priority] },
          { label: "Column", value: deletion.columnName },
        ]}
      />
      <Settled state={card.state} />
      <Buttons
        disabled={card.disabled}
        first="Confirm delete"
        second="Cancel"
        onFirst={() => void run()}
        onSecond={() => card.settle("cancelled", messages.cancelled)}
      />
    </Card>
  );
}
