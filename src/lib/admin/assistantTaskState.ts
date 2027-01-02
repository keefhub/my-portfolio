import type { ChecklistItem } from "@/lib/admin/taskChecklist";
import type { TaskColumn } from "@/lib/admin/taskColumns";
import type { LinkChoice, TaskLink } from "@/lib/admin/taskLinks";
import type { ActiveRepeat, TaskRepeat } from "@/lib/admin/taskRepeat";
import { sprintKey, sprintOfTask } from "@/lib/admin/taskSprints";
import type { TaskSprint, TaskSprintLink } from "@/lib/admin/taskSprints";
import { tagKey } from "@/lib/admin/taskTags";
import type { TaskTag, TaskTagLink } from "@/lib/admin/taskTags";
import type { Task, TaskPriority } from "@/lib/admin/tasks";

// What the assistant that changes or deletes one named task knows of a task: the board it reads, a task's state and the
// before and after of a change. Client-safe: it reads nothing, sends nothing and logs nothing.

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
  suggested?: string[];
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

export function linkKey(row: { kind: string; targetId: string }): string {
  return `${row.kind}:${row.targetId}`;
}

export function byTagKey(a: string, b: string): number {
  const x = tagKey(a);
  const y = tagKey(b);
  return x < y ? -1 : x > y ? 1 : 0;
}

export function byLinkKey(a: LinkRow, b: LinkRow): number {
  const x = linkKey(a);
  const y = linkKey(b);
  return x < y ? -1 : x > y ? 1 : 0;
}

// Two texts are the same when they match after trimming, collapsing whitespace and lower-casing.
export function norm(text: string): string {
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
