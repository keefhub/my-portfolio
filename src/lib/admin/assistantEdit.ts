import {
  ASSISTANT_MESSAGES,
  dueDay,
  hasForeignPictograph,
  isRecord,
  isStringList,
  readDue,
} from "@/lib/admin/assistant";
import type { AssistantServerReply, Due } from "@/lib/admin/assistant";
import { CHECKLIST_ITEM_LIMIT, checkItemText, checklistProblemMessage } from "@/lib/admin/taskChecklist";
import type { ChecklistItem } from "@/lib/admin/taskChecklist";
import type { TaskColumn } from "@/lib/admin/taskColumns";
import { LINK_LIMIT, LINK_MESSAGES } from "@/lib/admin/taskLinks";
import type { LinkChoice, TaskLink } from "@/lib/admin/taskLinks";
import { TASK_REPEATS, isTaskRepeat } from "@/lib/admin/taskRepeat";
import type { ActiveRepeat, TaskRepeat } from "@/lib/admin/taskRepeat";
import { sprintKey, sprintOfTask } from "@/lib/admin/taskSprints";
import type { TaskSprint, TaskSprintLink } from "@/lib/admin/taskSprints";
import { checkTagName, tagKey, tagProblemMessage } from "@/lib/admin/taskTags";
import type { TaskTag, TaskTagLink } from "@/lib/admin/taskTags";
import { TASK_PRIORITIES, checkTaskValues, taskProblemMessage } from "@/lib/admin/tasks";
import type { Task, TaskField, TaskPriority, TaskProblem } from "@/lib/admin/tasks";

// The rules of the assistant that changes or deletes one named task: finding the task, building its state before and
// after, and checking every task rule. Client-safe: it reads nothing, sends nothing and logs nothing.

export type LinkRow = { kind: "note" | "post"; targetId: string; title: string };

export type TaskCore = {
  title: string;
  description: string;
  priority: TaskPriority;
  dueDate: string | null;
  points: number | null;
  columnId: string;
  finishedOn: string | null;
};

export type TaskState = TaskCore & {
  tags: string[];
  checklist: string[];
  sprint: string | null;
  repeats: TaskRepeat;
  links: LinkRow[];
};

export type TaskEdit = {
  taskId: string;
  before: TaskState;
  after: TaskState;
  newTags: string[];
  addLinks: LinkRow[];
};

export type TaskDeletion = { taskId: string; before: TaskCore; columnName: string };

export type BoardData = {
  tasks: Task[];
  columns: TaskColumn[];
  tags: TaskTag[];
  tagLinks: TaskTagLink[];
  items: ChecklistItem[];
  sprints: TaskSprint[];
  sprintLinks: TaskSprintLink[];
  repeats: Array<{ taskId: string; period: ActiveRepeat }>;
  links: TaskLink[];
  choices: LinkChoice[];
};

function quoted(titles: readonly string[]): string {
  return titles.map((title) => `"${title}"`).join(", ");
}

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
  nothing: "That would not change the task. Nothing was changed.",
  notFound(name: string): string {
    return `No task matching "${name}" was found. Nothing was changed.`;
  },
  which(titles: readonly string[]): string {
    let list: string;
    if (titles.length > 5) {
      list = `${quoted(titles.slice(0, 5))} and ${titles.length - 5} more`;
    } else if (titles.length <= 1) {
      list = quoted(titles);
    } else {
      list = `${quoted(titles.slice(0, -1))} or "${titles[titles.length - 1]}"`;
    }
    return `Which task do you mean: ${list}? Nothing was changed.`;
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

export const notFound = EDIT_MESSAGES.notFound;
export const which = EDIT_MESSAGES.which;

function linkKey(row: { kind: string; targetId: string }): string {
  return `${row.kind}:${row.targetId}`;
}

function byTagKey(a: string, b: string): number {
  const x = tagKey(a);
  const y = tagKey(b);
  return x < y ? -1 : x > y ? 1 : 0;
}

function byLinkKey(a: LinkRow, b: LinkRow): number {
  const x = linkKey(a);
  const y = linkKey(b);
  return x < y ? -1 : x > y ? 1 : 0;
}

// Two texts are the same when they match after trimming, collapsing whitespace and lower-casing.
function norm(text: string): string {
  return text.trim().replace(/\s+/g, " ").toLowerCase();
}

export function stateOf(taskId: string, board: BoardData): TaskState | null {
  const task = board.tasks.find((item) => item.id === taskId);
  if (task === undefined) return null;
  const tagIds = new Set(board.tagLinks.filter((link) => link.taskId === taskId).map((link) => link.tagId));
  const tags = board.tags.filter((tag) => tagIds.has(tag.id)).map((tag) => tag.name).sort(byTagKey);
  const sprint = sprintOfTask(board.sprints, board.sprintLinks, taskId);
  const repeat = board.repeats.find((row) => row.taskId === taskId);
  const links: LinkRow[] = board.links
    .filter((link) => link.taskId === taskId)
    .map((link) => ({ kind: link.kind, targetId: link.targetId, title: link.title }))
    .sort(byLinkKey);
  return {
    title: task.title,
    description: task.description,
    priority: task.priority,
    dueDate: task.dueDate,
    points: task.points,
    columnId: task.columnId,
    finishedOn: task.finishedOn,
    tags,
    checklist: board.items.filter((item) => item.taskId === taskId).map((item) => item.text),
    sprint: sprint === null ? null : sprint.name,
    repeats: repeat === undefined ? "none" : repeat.period,
    links,
  };
}

export function sameCore(a: TaskCore, b: TaskCore): boolean {
  return (
    a.title === b.title &&
    a.description === b.description &&
    a.priority === b.priority &&
    a.dueDate === b.dueDate &&
    a.points === b.points &&
    a.columnId === b.columnId &&
    a.finishedOn === b.finishedOn
  );
}

function sameList(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && a.every((value, index) => value === b[index]);
}

export function sameState(a: TaskState, b: TaskState): boolean {
  if (!sameCore(a, b)) return false;
  if (!sameList(a.tags.map(tagKey), b.tags.map(tagKey))) return false;
  if (!sameList(a.checklist, b.checklist)) return false;
  if ((a.sprint === null) !== (b.sprint === null)) return false;
  if (a.sprint !== null && b.sprint !== null && sprintKey(a.sprint) !== sprintKey(b.sprint)) return false;
  if (a.repeats !== b.repeats) return false;
  return sameList(a.links.map(linkKey), b.links.map(linkKey));
}

export function findTask(
  name: string,
  tasks: readonly Task[],
): { kind: "one"; task: Task } | { kind: "none" } | { kind: "many"; tasks: Task[] } {
  const wanted = norm(name);
  const equal = tasks.filter((task) => norm(task.title) === wanted);
  const matches = equal.length > 0 ? equal : tasks.filter((task) => norm(task.title).includes(wanted));
  if (matches.length === 0) return { kind: "none" };
  if (matches.length === 1) return { kind: "one", task: matches[0] };
  return { kind: "many", tasks: matches };
}

function parseKind(text: string): Record<string, unknown> | null {
  try {
    const parsed: unknown = JSON.parse(text.trim());
    return isRecord(parsed) && (parsed.kind === "edit" || parsed.kind === "delete") ? parsed : null;
  } catch {
    return null;
  }
}

export function editKind(text: string): "edit" | "delete" | null {
  const parsed = parseKind(text);
  return parsed === null ? null : (parsed.kind as "edit" | "delete");
}

export function editNeedsChoices(text: string): boolean {
  const parsed = parseKind(text);
  return parsed !== null && parsed.kind === "edit" && Array.isArray(parsed.addLinks) && parsed.addLinks.length > 0;
}

type Context = { today: string; tagNames: readonly string[]; instruction: string };

const UNCLEAR: AssistantServerReply = { kind: "message", reason: "unclear", text: ASSISTANT_MESSAGES.unclear };
const SET_KEYS = ["title", "description", "priority", "points", "due", "sprint", "repeats"];
const TASK_FIELD_ORDER: TaskField[] = ["title", "description", "dueDate", "points"];
const PRIORITY_MESSAGE = "Priority must be low, medium, high or urgent.";

function rule(text: string): AssistantServerReply {
  return { kind: "message", reason: "rule", text };
}

function typedName(value: unknown, instruction: string): string | null {
  if (typeof value !== "string") return null;
  const length = Array.from(value.trim()).length;
  if (length < 1 || length > 200) return null;
  return instruction.includes(norm(value)) ? value : null;
}

type Set = {
  title?: string;
  description?: string | null;
  priority?: string;
  points?: number | null;
  due?: { due: Due };
  sprint?: string | null;
  repeats?: TaskRepeat;
};

function readSet(value: unknown): Set | null {
  if (value === undefined) return {};
  if (!isRecord(value)) return null;
  if (Object.keys(value).some((key) => !SET_KEYS.includes(key))) return null;
  const result: Set = {};
  if ("title" in value) {
    if (typeof value.title !== "string") return null;
    result.title = value.title;
  }
  if ("description" in value) {
    if (value.description !== null && typeof value.description !== "string") return null;
    result.description = value.description as string | null;
  }
  if ("priority" in value) {
    if (typeof value.priority !== "string") return null;
    result.priority = value.priority;
  }
  if ("points" in value) {
    if (value.points !== null && typeof value.points !== "number") return null;
    result.points = value.points as number | null;
  }
  if ("due" in value) {
    const due = readDue(value.due);
    if (!due.ok) return null;
    result.due = { due: due.due };
  }
  if ("sprint" in value) {
    if (value.sprint !== null && typeof value.sprint !== "string") return null;
    result.sprint = value.sprint as string | null;
  }
  if ("repeats" in value) {
    if (!isTaskRepeat(value.repeats)) return null;
    result.repeats = value.repeats;
  }
  return result;
}

function readLinkRequests(value: unknown): Array<{ kind: "note" | "post"; title: string }> | null {
  if (value === undefined) return [];
  if (!Array.isArray(value)) return null;
  const requests: Array<{ kind: "note" | "post"; title: string }> = [];
  for (const entry of value) {
    if (!isRecord(entry)) return null;
    const keys = Object.keys(entry);
    if (keys.length !== 2 || !keys.includes("kind") || !keys.includes("title")) return null;
    if ((entry.kind !== "note" && entry.kind !== "post") || typeof entry.title !== "string") return null;
    requests.push({ kind: entry.kind, title: entry.title });
  }
  return requests;
}

export function readEditReply(text: string, board: BoardData, context: Context): AssistantServerReply {
  const parsed = parseKind(text);
  if (parsed === null) return UNCLEAR;
  const instruction = norm(context.instruction);
  const rawName = typedName(parsed.name, instruction);
  if (rawName === null) return UNCLEAR;
  const name = rawName.trim();

  const found = findTask(name, board.tasks);
  if (found.kind === "none") return { kind: "message", reason: "not-found", text: EDIT_MESSAGES.notFound(name) };
  if (found.kind === "many") {
    return { kind: "message", reason: "ambiguous", text: EDIT_MESSAGES.which(found.tasks.map((task) => task.title)) };
  }
  const task = found.task;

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

  const set = readSet(parsed.set);
  if (set === null) return UNCLEAR;
  const lists: Record<"addTags" | "removeTags" | "addChecklist", string[]> = { addTags: [], removeTags: [], addChecklist: [] };
  for (const key of ["addTags", "removeTags", "addChecklist"] as const) {
    const value = parsed[key];
    if (value === undefined) continue;
    if (!isStringList(value)) return UNCLEAR;
    lists[key] = value;
  }
  const requests = readLinkRequests(parsed.addLinks);
  if (requests === null) return UNCLEAR;

  const words = [
    ...(set.title !== undefined ? [set.title] : []),
    ...(typeof set.description === "string" ? [set.description] : []),
    ...lists.addTags,
    ...lists.addChecklist,
    ...lists.removeTags,
  ];
  if (words.some((word) => hasForeignPictograph(word, context.instruction))) return UNCLEAR;

  let sprintName: string | null | undefined;
  if (set.sprint !== undefined) {
    if (set.sprint === null) sprintName = null;
    else if (typedName(set.sprint, instruction) === null) return UNCLEAR;
    else sprintName = set.sprint;
  }
  for (const request of requests) {
    if (typedName(request.title, instruction) === null) return UNCLEAR;
  }

  const before = stateOf(task.id, board);
  if (before === null) return UNCLEAR;
  const after: TaskState = { ...before, tags: [...before.tags], checklist: [...before.checklist], links: [...before.links] };

  if (sprintName !== undefined) {
    if (sprintName === null) after.sprint = null;
    else {
      const sprint = board.sprints.find((item) => sprintKey(item.name) === sprintKey(sprintName as string));
      if (sprint === undefined) return rule(EDIT_MESSAGES.sprintMissing(sprintName.trim()));
      after.sprint = sprint.name;
    }
  }
  if (set.repeats !== undefined && (TASK_REPEATS as readonly string[]).includes(set.repeats)) after.repeats = set.repeats;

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
  const removed = new Set(lists.removeTags.map(tagKey));
  after.tags = after.tags.filter((tag) => !removed.has(tagKey(tag)));
  for (const raw of lists.addTags) {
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
  for (const raw of lists.addChecklist) {
    const item = checkItemText(raw);
    if (!item.ok) return rule(checklistProblemMessage(item.problem));
    after.checklist.push(item.text);
  }
  if (after.checklist.length > CHECKLIST_ITEM_LIMIT) return rule(checklistProblemMessage("too-many"));

  // Task values.
  const checked = checkTaskValues({
    title: set.title !== undefined ? set.title : before.title,
    description: set.description !== undefined ? (set.description ?? "") : before.description,
    priority: before.priority,
    dueDate: set.due !== undefined ? dueDay(set.due.due, context.today) : before.dueDate,
    points: set.points !== undefined ? set.points : before.points,
  });
  if (!checked.ok) {
    const field = TASK_FIELD_ORDER.find((key) => checked.problems[key] !== undefined) as TaskField;
    return rule(taskProblemMessage(checked.problems[field] as TaskProblem));
  }
  if (set.priority !== undefined) {
    const lowered = set.priority.toLowerCase();
    if (!(TASK_PRIORITIES as readonly string[]).includes(lowered)) return rule(PRIORITY_MESSAGE);
    after.priority = lowered as TaskPriority;
  }
  after.title = checked.values.title;
  after.description = checked.values.description;
  after.dueDate = checked.values.dueDate;
  after.points = checked.values.points ?? null;

  if (sameState(before, after)) return { kind: "message", reason: "nothing", text: EDIT_MESSAGES.nothing };
  return { kind: "edit", edit: { taskId: task.id, before, after, newTags, addLinks } };
}
