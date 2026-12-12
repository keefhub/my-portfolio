import { ASSISTANT_MESSAGES, dueDay, readDue } from "@/lib/admin/assistant";
import type { AssistantServerReply, Due } from "@/lib/admin/assistant";
import { findTarget, firstProblem, hasForeignEmojiIn, notFoundText, nothingText } from "@/lib/admin/assistantReader";
import { byLinkKey, byTagKey, linkKey, norm, sameState, stateOf } from "@/lib/admin/assistantTaskState";
import type { BoardData, LinkRow, TaskCore, TaskState } from "@/lib/admin/assistantTaskState";
import { which as whichText } from "@/lib/admin/assistantText";
import { CHECKLIST_ITEM_LIMIT, checkItemText, checklistProblemMessage } from "@/lib/admin/taskChecklist";
import { LINK_LIMIT, LINK_MESSAGES } from "@/lib/admin/taskLinks";
import { isTaskRepeat } from "@/lib/admin/taskRepeat";
import { sprintKey } from "@/lib/admin/taskSprints";
import { checkTagName, tagKey, tagProblemMessage } from "@/lib/admin/taskTags";
import { TASK_PRIORITIES, checkTaskValues, taskProblemMessage } from "@/lib/admin/tasks";
import type { TaskField } from "@/lib/admin/tasks";
import { isObject, isString, isStringList, listOf, nullable, oneOf, optional, partial, pick, shape, isNumber } from "@/lib/admin/wire";

// The rules of the assistant that changes or deletes one named task: finding the task, building its state before and
// after, and checking every task rule. Client-safe: it reads nothing, sends nothing and logs nothing.

export const EDIT_MESSAGES = {
  rejected: "Nothing was changed.",
  cancelled: "Nothing was deleted.",
  saved: "Task saved.",
  deleted: "Task deleted.",
  changed: "The task changed since the proposal was made. Nothing was saved. Ask again for a fresh proposal.",
  gone: "The task no longer exists. Nothing was saved.",
  changedDelete: "The task changed since the proposal was made. Nothing was deleted. Ask again for a fresh proposal.",
  goneDelete: "The task no longer exists. Nothing was deleted.",
  notSaved: "The task was not saved. Try again.",
  notDeleted: "The task was not deleted. Try again.",
  partial: "The task was only partly changed. Open the Tasks board to check it.",
  nothing: nothingText("task"),
  notFound(name: string): string {
    return notFoundText("task", name);
  },
  which(titles: readonly string[]): string {
    return whichText("task", titles, true);
  },
  sprintMissing(name: string): string {
    return `No sprint named "${name}" was found. Nothing was changed.`;
  },
  linkMissing(kind: "note" | "post", title: string): string {
    return `No ${kind} titled "${title}" was found. Nothing was changed.`;
  },
  linkAmbiguous(kind: "note" | "post", title: string): string {
    return `More than one ${kind} is titled "${title}". Nothing was changed.`;
  },
};

export const editKinds: readonly string[] = ["edit", "delete"];

function editReplyOf(value: unknown): Record<string, unknown> | null {
  return isObject(value) && (value.kind === "edit" || value.kind === "delete") ? value : null;
}

function needsChoices(parsed: Record<string, unknown>): boolean {
  return parsed.kind === "edit" && Array.isArray(parsed.addLinks) && parsed.addLinks.length > 0;
}

type Context = { today: string; tagNames: readonly string[]; instruction: string };

const UNCLEAR: AssistantServerReply = { kind: "message", reason: "unclear", text: ASSISTANT_MESSAGES.unclear };
const TASK_FIELD_ORDER: TaskField[] = ["title", "description", "dueDate", "points"];
const PRIORITY_MESSAGE = "Priority must be low, medium, high or urgent.";
const isPriority = oneOf(TASK_PRIORITIES);

function rule(text: string): AssistantServerReply {
  return { kind: "message", reason: "rule", text };
}

function typedName(value: unknown, instruction: string): string | null {
  if (typeof value !== "string") return null;
  const length = Array.from(value.trim()).length;
  if (length < 1 || length > 200) return null;
  return instruction.includes(norm(value)) ? value : null;
}

const isDue = (value: unknown): value is unknown => readDue(value).ok;

// What the model may change about a task, under set; a key it does not name makes the reply unclear.
const SET = partial({
  title: isString,
  description: nullable(isString),
  priority: isString,
  points: nullable(isNumber),
  due: isDue,
  sprint: nullable(isString),
  repeats: isTaskRepeat,
});

const EDIT_FIELDS = pick({
  set: optional(SET),
  addTags: optional(isStringList),
  removeTags: optional(isStringList),
  addChecklist: optional(isStringList),
  addLinks: optional(listOf(shape({ kind: oneOf(["note", "post"]), title: isString }))),
});

function dueChange(value: unknown): { due: Due } | undefined {
  const read = readDue(value);
  return value === undefined || !read.ok ? undefined : { due: read.due };
}

// The board is read only for a reply that is an edit or a delete, with the link choices only when the edit asks for links.
export async function readEditReply(
  value: unknown,
  load: (needsLinkChoices: boolean) => Promise<BoardData>,
  context: Context,
): Promise<AssistantServerReply> {
  const parsed = editReplyOf(value);
  if (parsed === null) return UNCLEAR;
  const board = await load(needsChoices(parsed));
  const instruction = norm(context.instruction);
  const rawName = typedName(parsed.name, instruction);
  if (rawName === null) return UNCLEAR;
  const name = rawName.trim();

  const found = findTarget(board.tasks, name, { names: (task) => [task.title], label: (task) => task.title, normalise: norm });
  if (found.kind === "none") return { kind: "message", reason: "not-found", text: EDIT_MESSAGES.notFound(name) };
  if (found.kind === "many") return { kind: "message", reason: "ambiguous", text: EDIT_MESSAGES.which(found.labels) };
  const task = found.item;

  if (parsed.kind === "delete") {
    const before = stateOf(task.id, board);
    if (before === null) return UNCLEAR;
    const core: TaskCore = {
      title: before.title,
      description: before.description,
      priority: before.priority,
      dueDate: before.dueDate,
      points: before.points,
      columnId: before.columnId,
      finishedOn: before.finishedOn,
    };
    const column = board.columns.find((item) => item.id === task.columnId);
    return { kind: "delete", deletion: { taskId: task.id, before: core, columnName: column === undefined ? "" : column.name } };
  }

  if (!EDIT_FIELDS(parsed)) return UNCLEAR;
  const set = parsed.set ?? {};
  const addTags = parsed.addTags ?? [];
  const removeTags = parsed.removeTags ?? [];
  const addChecklist = parsed.addChecklist ?? [];
  const requests = parsed.addLinks ?? [];

  const words = [
    ...(set.title !== undefined ? [set.title] : []),
    ...(typeof set.description === "string" ? [set.description] : []),
    ...addTags,
    ...addChecklist,
    ...removeTags,
  ];
  if (hasForeignEmojiIn(words, context.instruction, true)) return UNCLEAR;

  const sprintName = set.sprint;
  if (typeof sprintName === "string" && typedName(sprintName, instruction) === null) return UNCLEAR;
  for (const request of requests) {
    if (typedName(request.title, instruction) === null) return UNCLEAR;
  }

  const before = stateOf(task.id, board);
  if (before === null) return UNCLEAR;
  const after: TaskState = { ...before, tags: [...before.tags], checklist: [...before.checklist], links: [...before.links] };

  if (sprintName !== undefined) {
    if (sprintName === null) after.sprint = null;
    else {
      const sprint = board.sprints.find((item) => sprintKey(item.name) === sprintKey(sprintName));
      if (sprint === undefined) return rule(EDIT_MESSAGES.sprintMissing(sprintName.trim()));
      after.sprint = sprint.name;
    }
  }
  if (set.repeats !== undefined) after.repeats = set.repeats;

  // Links.
  const addLinks: LinkRow[] = [];
  for (const request of requests) {
    const title = request.title.trim();
    const matches = board.choices.filter((choice) => choice.kind === request.kind && norm(choice.title) === norm(title));
    if (matches.length === 0) return rule(EDIT_MESSAGES.linkMissing(request.kind, title));
    if (matches.length > 1) return rule(EDIT_MESSAGES.linkAmbiguous(request.kind, title));
    const row: LinkRow = { kind: matches[0].kind, targetId: matches[0].targetId, title: matches[0].title };
    if (after.links.some((existing) => linkKey(existing) === linkKey(row))) continue;
    after.links.push(row);
    addLinks.push(row);
  }
  if (after.links.length > LINK_LIMIT) return rule(LINK_MESSAGES.tooMany);
  after.links.sort(byLinkKey);

  // Tags.
  const newTags: string[] = [];
  const removed = new Set(removeTags.map(tagKey));
  after.tags = after.tags.filter((tag) => !removed.has(tagKey(tag)));
  for (const raw of addTags) {
    const tag = checkTagName(raw, []);
    if (!tag.ok) return rule(tagProblemMessage(tag.problem));
    const key = tagKey(tag.name);
    if (after.tags.some((existing) => tagKey(existing) === key)) continue;
    const known = board.tags.find((item) => tagKey(item.name) === key);
    after.tags.push(known !== undefined ? known.name : tag.name);
    if (known === undefined) newTags.push(tag.name);
  }
  after.tags.sort(byTagKey);

  // Checklist.
  for (const raw of addChecklist) {
    const item = checkItemText(raw);
    if (!item.ok) return rule(checklistProblemMessage(item.problem));
    after.checklist.push(item.text);
  }
  if (after.checklist.length > CHECKLIST_ITEM_LIMIT) return rule(checklistProblemMessage("too-many"));

  // Task values.
  const due = dueChange(set.due);
  const checked = checkTaskValues({
    title: set.title !== undefined ? set.title : before.title,
    description: set.description !== undefined ? (set.description ?? "") : before.description,
    priority: before.priority,
    dueDate: due !== undefined ? dueDay(due.due, context.today) : before.dueDate,
    points: set.points !== undefined ? set.points : before.points,
  });
  if (!checked.ok) {
    const problem = firstProblem(TASK_FIELD_ORDER, checked.problems);
    return problem === null ? UNCLEAR : rule(taskProblemMessage(problem));
  }
  if (set.priority !== undefined) {
    const lowered = set.priority.toLowerCase();
    if (!isPriority(lowered)) return rule(PRIORITY_MESSAGE);
    after.priority = lowered;
  }
  after.title = checked.values.title;
  after.description = checked.values.description;
  after.dueDate = checked.values.dueDate;
  after.points = checked.values.points ?? null;

  if (sameState(before, after)) return { kind: "message", reason: "nothing", text: EDIT_MESSAGES.nothing };
  return { kind: "edit", edit: { taskId: task.id, before, after, newTags, addLinks } };
}
