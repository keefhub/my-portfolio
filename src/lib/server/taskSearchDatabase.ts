import "server-only";
import {
  TASK_PARTS_KEY,
  clientFor,
  runTaskSearch,
  runTasks,
  standInWriteQueue,
  type NotePartInput,
} from "@/lib/server/database";
import { readStandInList, writeStandInList } from "@/lib/server/standin";
import {
  TASK_IDS_SQL,
  TASK_PARTS_DELETE_SQL,
  TASK_PARTS_INSERT_SQL,
  TASK_PARTS_ORPHANS_SQL,
  TASK_READ_SQL,
  TASK_SEARCH_STATES_SQL,
} from "@/lib/server/taskSearchSql";
import { taskHashOf, type TaskSearchText } from "@/lib/server/taskSearchText";

// The task reads and writes of the question-time set-up: the pieces of a task's text and the numbers kept for them.

export type TaskSearchRow = { id: string; searchable: boolean };

const TASKS_KEY = "tasks";
const ITEMS_KEY = "task_checklist_items";
const NOTES_KEY = "task_notes";

const serialiseTaskWrite = standInWriteQueue();

function recordOf(value: unknown): Record<string, unknown> | null {
  return typeof value === "object" && value !== null && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
}

function textsByTask(list: unknown[]): Map<string, string[]> {
  const map = new Map<string, string[]>();
  for (const element of list) {
    const record = recordOf(element);
    if (record === null || typeof record.taskId !== "string" || typeof record.text !== "string") continue;
    const texts = map.get(record.taskId) ?? [];
    texts.push(record.text);
    map.set(record.taskId, texts);
  }
  return map;
}

// Every stand-in task with the text Ask would send, in stored order.
async function standInTasks(path: string): Promise<{ id: string; text: TaskSearchText }[]> {
  const items = textsByTask(await readStandInList(path, ITEMS_KEY));
  const notes = textsByTask(await readStandInList(path, NOTES_KEY));
  const tasks: { id: string; text: TaskSearchText }[] = [];
  for (const element of await readStandInList(path, TASKS_KEY)) {
    const record = recordOf(element);
    if (record === null || typeof record.id !== "string" || typeof record.title !== "string") continue;
    tasks.push({
      id: record.id,
      text: {
        title: record.title,
        description: typeof record.description === "string" ? record.description : "",
        items: items.get(record.id) ?? [],
        notes: notes.get(record.id) ?? [],
      },
    });
  }
  return tasks;
}

function partTaskId(value: unknown): string | null {
  const record = recordOf(value);
  return record !== null && typeof record.taskId === "string" ? record.taskId : null;
}

// One element per task in the order of saving; a task is searchable when stored pieces exist for its current text.
export async function readTaskSearchStates(model: string, dimensions: number): Promise<TaskSearchRow[]> {
  return runTaskSearch("read", async (setting, path) => {
    if (path !== null) {
      const tasks = await standInTasks(path);
      const parts = (await readStandInList(path, TASK_PARTS_KEY)).map(recordOf);
      return tasks.map(({ id, text }) => {
        const hash = taskHashOf(text);
        return {
          id,
          searchable: parts.some(
            (part) => part !== null && part.taskId === id && part.model === model && part.dimensions === dimensions && part.taskHash === hash,
          ),
        };
      });
    }
    const rows = await clientFor(setting).unsafe(TASK_SEARCH_STATES_SQL, [model, dimensions]);
    return rows.map((row) => {
      const item = row as unknown as { id: string; searchable: unknown };
      return { id: item.id, searchable: item.searchable === true };
    });
  });
}

// Removes the stored pieces of tasks that no longer exist.
export async function deleteOrphanTaskParts(): Promise<void> {
  await runTaskSearch("write", async (setting, path) => {
    if (path !== null) {
      await serialiseTaskWrite(async () => {
        const ids = new Set((await standInTasks(path)).map((task) => task.id));
        const stored = await readStandInList(path, TASK_PARTS_KEY);
        const kept = stored.filter((element) => {
          const id = partTaskId(element);
          return id !== null && ids.has(id);
        });
        if (kept.length !== stored.length) await writeStandInList(path, TASK_PARTS_KEY, kept);
      });
      return;
    }
    await clientFor(setting).unsafe(TASK_PARTS_ORPHANS_SQL);
  });
}

// The text of one task for Ask; null when the task does not exist.
export async function readTaskForSearch(id: string): Promise<TaskSearchText | null> {
  return runTaskSearch("read", async (setting, path) => {
    if (path !== null) {
      const found = (await standInTasks(path)).find((task) => task.id === id);
      return found === undefined ? null : found.text;
    }
    const rows = await clientFor(setting).unsafe(TASK_READ_SQL, [id]);
    if (rows.length === 0) return null;
    const row = rows[0] as unknown as { title: string; description: string; items: unknown; notes: unknown };
    const strings = (value: unknown): string[] =>
      (Array.isArray(value) ? value : []).filter((entry): entry is string => typeof entry === "string");
    return { title: row.title, description: row.description, items: strings(row.items), notes: strings(row.notes) };
  });
}

// Replaces a task's pieces. No lock and no guard on the task: pieces of text that no longer matches are hidden by the fingerprint.
export async function writeTaskParts(input: {
  id: string;
  hash: string;
  model: string;
  dimensions: number;
  parts: NotePartInput[];
}): Promise<void> {
  await runTaskSearch("write", async (setting, path) => {
    if (path !== null) {
      await serialiseTaskWrite(async () => {
        const stored = await readStandInList(path, TASK_PARTS_KEY);
        const createdAt = new Date().toISOString();
        const next = [
          ...stored.filter((element) => partTaskId(element) !== input.id),
          ...input.parts.map((part) => ({
            taskId: input.id,
            ordinal: part.ordinal,
            headingPath: part.headingPath,
            content: part.content,
            taskHash: input.hash,
            model: input.model,
            dimensions: input.dimensions,
            embedding: part.embedding,
            createdAt,
          })),
        ];
        await writeStandInList(path, TASK_PARTS_KEY, next);
      });
      return;
    }
    await clientFor(setting).begin(async (tx) => {
      await tx.unsafe(TASK_PARTS_DELETE_SQL, [input.id]);
      await tx.unsafe(TASK_PARTS_INSERT_SQL, [
        input.id,
        input.hash,
        input.model,
        input.dimensions,
        JSON.stringify(
          input.parts.map((part) => ({
            ordinal: part.ordinal,
            headingPath: part.headingPath,
            content: part.content,
            embedding: part.embedding,
          })),
        ),
      ]);
    });
  });
}

// Stand-in only: every stored task's id with its title and fingerprint, read with a path the caller already holds.
export async function readStandInTaskOwners(path: string): Promise<Map<string, { title: string; hash: string }>> {
  const owners = new Map<string, { title: string; hash: string }>();
  for (const { id, text } of await standInTasks(path)) owners.set(id, { title: text.title, hash: taskHashOf(text) });
  return owners;
}

// The ids of every task; an error propagates to the caller.
export async function readTaskIds(): Promise<string[]> {
  return runTasks("read", async (setting, path) => {
    if (path !== null) {
      const ids: string[] = [];
      for (const element of await readStandInList(path, TASKS_KEY)) {
        const record = recordOf(element);
        if (record !== null && typeof record.id === "string") ids.push(record.id);
      }
      return ids;
    }
    const rows = await clientFor(setting).unsafe(TASK_IDS_SQL);
    return rows.map((row) => (row as unknown as { id: string }).id);
  });
}
