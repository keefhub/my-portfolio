import "server-only";
import { randomUUID } from "node:crypto";
import { LIST_ID_PATTERN } from "@/lib/admin/list";
import {
  LINK_LIMIT,
  isLinkKind,
  readStoredLink,
  sortChoices,
  type LinkChoice,
  type LinkKind,
  type LinkProblem,
  type TaskLink,
} from "@/lib/admin/taskLinks";
import { hasOnlyKeys, isObject } from "@/lib/admin/wire";
import { clientFor, standInWriteQueue } from "@/lib/server/database";
import { runTasks } from "@/lib/server/taskRunners";
import { createNoteService } from "@/lib/server/noteStore";
import { createPostService } from "@/lib/server/postStore";
import { readStandInList, writeStandInList } from "@/lib/server/standin";
import {
  TASKS_LINK_DELETE_SQL,
  TASKS_LINK_DUPLICATE_SQL,
  TASKS_LINK_INSERT_SQL,
  TASKS_LINK_LIST_SQL,
  TASKS_LINK_TASK_SQL,
} from "@/lib/server/taskSql";

// The owner's links from tasks to notes and posts: list, choices, add, remove. Notes and posts are only read.

export type TaskLinkService = {
  list(): Promise<TaskLink[]>;
  choices(): Promise<LinkChoice[]>;
  add(
    body: unknown,
  ): Promise<{ link: TaskLink } | { problem: "invalid" | "task-not-found" | "target-not-found" | LinkProblem }>;
  remove(id: unknown): Promise<"deleted" | "invalid" | "not-found">;
};

const LINKS_KEY = "task_links";
const TASKS_KEY = "tasks";
const SLUG_PATTERN = /^[a-z0-9-]+$/;

type StoredLink = { id: string; taskId: string; kind: LinkKind; targetId: string; title: string };

function storedLinks(stored: unknown[]): StoredLink[] {
  const links: StoredLink[] = [];
  for (const element of stored) {
    const link = readStoredLink(element);
    if (link !== null) links.push(link);
  }
  return links;
}

function plain(row: StoredLink): StoredLink {
  return { id: row.id, taskId: row.taskId, kind: row.kind, targetId: row.targetId, title: row.title };
}

async function noteTitles(): Promise<Map<string, string>> {
  const map = new Map<string, string>();
  for (const note of await createNoteService().list()) map.set(note.id, note.title);
  return map;
}

async function postTitles(): Promise<Map<string, string>> {
  const map = new Map<string, string>();
  for (const entry of await createPostService().list()) map.set(entry.content.slug, entry.content.title);
  return map;
}

function errorCode(error: unknown): unknown {
  return typeof error === "object" && error !== null ? (error as { code?: unknown }).code : undefined;
}

export function createTaskLinkService(): TaskLinkService {
  const serialise = standInWriteQueue();

  return {
    async list() {
      const rows = await runTasks("read", async (setting, path) => {
        if (path !== null) return storedLinks(await readStandInList(path, LINKS_KEY)).map(plain);
        return [...(await clientFor(setting).unsafe<StoredLink[]>(TASKS_LINK_LIST_SQL))].map(plain);
      });
      const notes = rows.some((row) => row.kind === "note") ? await noteTitles() : new Map<string, string>();
      const posts = rows.some((row) => row.kind === "post") ? await postTitles() : new Map<string, string>();
      return rows.map((row) => {
        const current = (row.kind === "note" ? notes : posts).get(row.targetId);
        return {
          id: row.id,
          taskId: row.taskId,
          kind: row.kind,
          targetId: row.targetId,
          title: current ?? row.title,
          available: current !== undefined,
        };
      });
    },

    async choices() {
      const notes = await createNoteService().list();
      const posts = await createPostService().list();
      return sortChoices([
        ...notes.map((note) => ({ kind: "note" as const, targetId: note.id, title: note.title })),
        ...posts.map((entry) => ({ kind: "post" as const, targetId: entry.content.slug, title: entry.content.title })),
      ]);
    },

    async add(body) {
      if (!isObject(body) || !hasOnlyKeys(body, ["taskId", "kind", "targetId"])) return { problem: "invalid" };
      const { taskId, kind, targetId } = body;
      if (typeof taskId !== "string" || !LIST_ID_PATTERN.test(taskId)) return { problem: "invalid" };
      if (!isLinkKind(kind) || typeof targetId !== "string") return { problem: "invalid" };
      if (!(kind === "note" ? LIST_ID_PATTERN : SLUG_PATTERN).test(targetId)) return { problem: "invalid" };

      const title = (kind === "note" ? await noteTitles() : await postTitles()).get(targetId);
      if (title === undefined) return { problem: "target-not-found" };

      return runTasks("write", async (setting, path) => {
        if (path !== null) {
          return serialise(async () => {
            const tasks = await readStandInList(path, TASKS_KEY);
            if (!tasks.some((task) => isObject(task) && task.id === taskId)) {
              return { problem: "task-not-found" as const };
            }
            const raw = await readStandInList(path, LINKS_KEY);
            const mine = storedLinks(raw).filter((link) => link.taskId === taskId);
            if (mine.some((link) => link.kind === kind && link.targetId === targetId)) {
              return { problem: "duplicate" as const };
            }
            if (mine.length >= LINK_LIMIT) return { problem: "too-many" as const };
            const stored = { id: randomUUID(), taskId, kind, targetId, title };
            await writeStandInList(path, LINKS_KEY, [...raw, stored]);
            return { link: { ...stored, available: true } };
          });
        }
        const sql = clientFor(setting);
        try {
          if ((await sql.unsafe(TASKS_LINK_TASK_SQL, [taskId])).length === 0) {
            return { problem: "task-not-found" as const };
          }
          if ((await sql.unsafe(TASKS_LINK_DUPLICATE_SQL, [taskId, kind, targetId])).length > 0) {
            return { problem: "duplicate" as const };
          }
          const rows = await sql.unsafe<StoredLink[]>(TASKS_LINK_INSERT_SQL, [randomUUID(), taskId, kind, targetId, title]);
          if (rows.length === 0) return { problem: "too-many" as const };
          return { link: { ...plain(rows[0]), available: true } };
        } catch (error) {
          const code = errorCode(error);
          if (code === "23505") return { problem: "duplicate" as const };
          if (code === "23503") return { problem: "task-not-found" as const };
          throw error;
        }
      });
    },

    async remove(id) {
      if (typeof id !== "string" || !LIST_ID_PATTERN.test(id)) return "invalid";
      return runTasks("write", async (setting, path) => {
        if (path !== null) {
          return serialise(async () => {
            const raw = await readStandInList(path, LINKS_KEY);
            if (!storedLinks(raw).some((link) => link.id === id)) return "not-found" as const;
            await writeStandInList(
              path,
              LINKS_KEY,
              raw.filter((element) => readStoredLink(element)?.id !== id),
            );
            return "deleted" as const;
          });
        }
        const rows = await clientFor(setting).unsafe<{ id: string }[]>(TASKS_LINK_DELETE_SQL, [id]);
        return rows.length === 0 ? ("not-found" as const) : ("deleted" as const);
      });
    },
  };
}
