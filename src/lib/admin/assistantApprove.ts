import type { TaskProposal } from "@/lib/admin/assistant";
import type { ChecklistItem } from "@/lib/admin/taskChecklist";
import type { TaskColumn } from "@/lib/admin/taskColumns";
import { columnsStore, checklistStore, tagsStore, tasksStore } from "@/lib/admin/taskStores";
import { tagKey } from "@/lib/admin/taskTags";
import type { TagColour, TaskTag } from "@/lib/admin/taskTags";
import { DEFAULT_PRIORITY } from "@/lib/admin/tasks";
import type { Task, TaskValues } from "@/lib/admin/tasks";

export type ApproveResult = { ok: true } | { ok: false; kind: "not-saved" | "partial" };

export type ApproveStores = {
  columns: { list(): Promise<TaskColumn[]> };
  tasks: { add(columnId: string, values: TaskValues): Promise<Task>; remove(id: string): Promise<void> };
  tags: {
    list(): Promise<{ tags: TaskTag[] }>;
    add(name: string, colour: TagColour): Promise<TaskTag>;
    setForTask(taskId: string, tagIds: string[]): Promise<string[]>;
  };
  checklist: { add(taskId: string, text: string): Promise<ChecklistItem> };
};

const DEFAULT_STORES: ApproveStores = { columns: columnsStore, tasks: tasksStore, tags: tagsStore, checklist: checklistStore };
const NEW_TAG_COLOUR: TagColour = 1;

// Saves an approved proposal through the existing task stores, in the order of the Tasks section's own saves.
// A failure after the task exists removes it again, so the board never keeps a half-made task.
export async function approveTaskProposal(proposal: TaskProposal, stores: ApproveStores = DEFAULT_STORES): Promise<ApproveResult> {
  let taskId: string | null = null;
  try {
    const columns = await stores.columns.list();
    if (columns.length === 0) return { ok: false, kind: "not-saved" };

    let tagIds: string[] = [];
    if (proposal.tags.length > 0) {
      const known = (await stores.tags.list()).tags;
      for (const wanted of proposal.tags) {
        const match = known.find((tag) => tagKey(tag.name) === tagKey(wanted.name));
        if (match !== undefined) {
          tagIds.push(match.id);
        } else {
          const created = await stores.tags.add(wanted.name, NEW_TAG_COLOUR);
          known.push(created);
          tagIds.push(created.id);
        }
      }
      tagIds = Array.from(new Set(tagIds));
    }

    const values: TaskValues = {
      title: proposal.title,
      description: proposal.description,
      priority: proposal.priority ?? DEFAULT_PRIORITY,
      dueDate: proposal.dueDate,
      ...(proposal.points !== null ? { points: proposal.points } : {}),
    };
    const task = await stores.tasks.add(columns[0].id, values);
    taskId = task.id;

    if (proposal.tags.length > 0) await stores.tags.setForTask(task.id, tagIds);
    for (const text of proposal.checklist) await stores.checklist.add(task.id, text);
    return { ok: true };
  } catch {
    if (taskId === null) return { ok: false, kind: "not-saved" };
    try {
      await stores.tasks.remove(taskId);
      return { ok: false, kind: "not-saved" };
    } catch {
      return { ok: false, kind: "partial" };
    }
  }
}
