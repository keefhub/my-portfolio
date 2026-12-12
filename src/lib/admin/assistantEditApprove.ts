import { sameCore, sameState, stateOf } from "@/lib/admin/assistantEdit";
import type { BoardData, TaskDeletion, TaskEdit } from "@/lib/admin/assistantEdit";
import type { ChecklistItem } from "@/lib/admin/taskChecklist";
import type { LinkChoice, TaskLink } from "@/lib/admin/taskLinks";
import type { ActiveRepeat } from "@/lib/admin/taskRepeat";
import { checklistStore, linksStore, repeatsStore, sprintsStore, tagsStore, tasksStore } from "@/lib/admin/taskStores";
import { sprintKey } from "@/lib/admin/taskSprints";
import type { TaskSprint, TaskSprintLink } from "@/lib/admin/taskSprints";
import { tagKey } from "@/lib/admin/taskTags";
import type { TagColour, TaskTag, TaskTagLink } from "@/lib/admin/taskTags";
import type { Task, TaskValues } from "@/lib/admin/tasks";

export type EditResult = { ok: true } | { ok: false; kind: "not-saved" | "partial" | "changed" | "gone" };
export type DeleteResult = { ok: true } | { ok: false; kind: "not-deleted" | "changed" | "gone" };

export type EditStores = {
  tasks: { list(): Promise<Task[]>; change(id: string, values: TaskValues): Promise<Task> };
  tags: {
    list(): Promise<{ tags: TaskTag[]; links: TaskTagLink[] }>;
    add(name: string, colour: TagColour): Promise<TaskTag>;
    setForTask(taskId: string, tagIds: string[]): Promise<string[]>;
  };
  checklist: {
    list(): Promise<ChecklistItem[]>;
    add(taskId: string, text: string): Promise<ChecklistItem>;
    remove(id: string): Promise<void>;
  };
  sprints: { list(): Promise<{ sprints: TaskSprint[]; links: TaskSprintLink[] }> };
  repeats: { list(): Promise<Array<{ taskId: string; period: ActiveRepeat }>> };
  links: {
    list(): Promise<TaskLink[]>;
    add(taskId: string, choice: LinkChoice): Promise<TaskLink>;
    remove(id: string): Promise<void>;
  };
};

const DEFAULT_STORES: EditStores = {
  tasks: tasksStore,
  tags: tagsStore,
  checklist: checklistStore,
  sprints: sprintsStore,
  repeats: repeatsStore,
  links: linksStore,
};

const NEW_TAG_COLOUR: TagColour = 1;

// The board's tasks, tags, checklist items, sprints, repeats and links, read together. Throws when a read fails.
export async function readBoardState(stores: EditStores = DEFAULT_STORES): Promise<BoardData> {
  const [tasks, tags, items, sprints, repeats, links] = await Promise.all([
    stores.tasks.list(),
    stores.tags.list(),
    stores.checklist.list(),
    stores.sprints.list(),
    stores.repeats.list(),
    stores.links.list(),
  ]);
  return {
    tasks,
    columns: [],
    tags: tags.tags,
    tagLinks: tags.links,
    items,
    sprints: sprints.sprints,
    sprintLinks: sprints.links,
    repeats,
    links,
    choices: [],
  };
}

function sameSprint(a: string | null, b: string | null): boolean {
  if (a === null || b === null) return a === b;
  return sprintKey(a) === sprintKey(b);
}

// Saves an approved edit through the existing stores, after a fresh read shows the task is as it was proposed.
// A failure after the task values were saved undoes what was done, in reverse.
export async function approveTaskEdit(edit: TaskEdit, stores: EditStores = DEFAULT_STORES): Promise<EditResult> {
  let board: BoardData;
  try {
    board = await readBoardState(stores);
  } catch {
    return { ok: false, kind: "not-saved" };
  }
  const current = stateOf(edit.taskId, board);
  if (current === null) return { ok: false, kind: "gone" };
  if (!sameState(edit.before, current)) return { ok: false, kind: "changed" };
  const { before, after } = edit;

  let afterSprintId: string | null = null;
  if (after.sprint !== null) {
    const sprint = board.sprints.find((item) => sprintKey(item.name) === sprintKey(after.sprint as string));
    if (sprint === undefined) return { ok: false, kind: "changed" };
    afterSprintId = sprint.id;
  }
  let beforeSprintId: string | null = null;
  if (before.sprint !== null) {
    const sprint = board.sprints.find((item) => sprintKey(item.name) === sprintKey(before.sprint as string));
    beforeSprintId = sprint === undefined ? null : sprint.id;
  }

  const sprintDiffers = !sameSprint(before.sprint, after.sprint);
  const repeatsDiffer = before.repeats !== after.repeats;
  const valuesDiffer =
    before.title !== after.title ||
    before.description !== after.description ||
    before.priority !== after.priority ||
    before.dueDate !== after.dueDate ||
    before.points !== after.points ||
    sprintDiffers ||
    repeatsDiffer;

  const undo: Array<() => Promise<unknown>> = [];

  try {
    if (valuesDiffer) {
      await stores.tasks.change(edit.taskId, {
        title: after.title,
        description: after.description,
        priority: after.priority,
        dueDate: after.dueDate,
        points: after.points,
        ...(repeatsDiffer ? { repeats: after.repeats } : {}),
        ...(sprintDiffers ? { sprintId: afterSprintId } : {}),
      });
      undo.push(() =>
        stores.tasks.change(edit.taskId, {
          title: before.title,
          description: before.description,
          priority: before.priority,
          dueDate: before.dueDate,
          points: before.points,
          ...(repeatsDiffer ? { repeats: before.repeats } : {}),
          ...(sprintDiffers ? { sprintId: beforeSprintId } : {}),
        }),
      );
    }
  } catch {
    return { ok: false, kind: "not-saved" };
  }

  try {
    const tagsDiffer =
      before.tags.length !== after.tags.length || before.tags.some((tag, index) => tagKey(tag) !== tagKey(after.tags[index]));
    if (tagsDiffer) {
      const known = [...board.tags];
      const beforeIds = before.tags.flatMap((name) => known.filter((tag) => tagKey(tag.name) === tagKey(name)).map((tag) => tag.id));
      for (const name of edit.newTags) {
        if (known.some((tag) => tagKey(tag.name) === tagKey(name))) continue;
        known.push(await stores.tags.add(name, NEW_TAG_COLOUR));
      }
      const afterIds = Array.from(
        new Set(after.tags.flatMap((name) => known.filter((tag) => tagKey(tag.name) === tagKey(name)).map((tag) => tag.id))),
      );
      undo.push(() => stores.tags.setForTask(edit.taskId, beforeIds));
      await stores.tags.setForTask(edit.taskId, afterIds);
    }

    for (const text of after.checklist.slice(before.checklist.length)) {
      const item = await stores.checklist.add(edit.taskId, text);
      undo.push(() => stores.checklist.remove(item.id));
    }

    for (const link of edit.addLinks) {
      const added = await stores.links.add(edit.taskId, { kind: link.kind, targetId: link.targetId, title: link.title });
      undo.push(() => stores.links.remove(added.id));
    }
  } catch {
    try {
      for (const step of undo.reverse()) await step();
      return { ok: false, kind: "not-saved" };
    } catch {
      return { ok: false, kind: "partial" };
    }
  }
  return { ok: true };
}

// Deletes the task of an approved deletion, after a fresh read shows it is still as it was proposed.
export async function confirmTaskDelete(
  deletion: TaskDeletion,
  stores: { tasks: { list(): Promise<Task[]>; remove(id: string): Promise<void> } } = { tasks: tasksStore },
): Promise<DeleteResult> {
  let tasks: Task[];
  try {
    tasks = await stores.tasks.list();
  } catch {
    return { ok: false, kind: "not-deleted" };
  }
  const task = tasks.find((item) => item.id === deletion.taskId);
  if (task === undefined) return { ok: false, kind: "gone" };
  if (!sameCore(deletion.before, task)) return { ok: false, kind: "changed" };
  try {
    await stores.tasks.remove(deletion.taskId);
  } catch {
    return { ok: false, kind: "not-deleted" };
  }
  return { ok: true };
}
