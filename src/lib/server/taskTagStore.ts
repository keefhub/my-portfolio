import "server-only";
import { randomUUID } from "node:crypto";
import { LIST_ID_PATTERN } from "@/lib/admin/list";
import {
  checkTagName,
  isTagColour,
  tagKey,
  type TagColour,
  type TagNameProblem,
  type TaskTag,
  type TaskTagLink,
} from "@/lib/admin/taskTags";
import { hasOnlyKeys, isObject } from "@/lib/admin/wire";
import { clientFor, standInWriteQueue } from "@/lib/server/database";
import { runTags } from "@/lib/server/taskRunners";
import { readStandInList, writeStandInList } from "@/lib/server/standin";
import {
  LINKS_DELETE_FOR_TASK_SQL,
  LINKS_INSERT_SQL,
  LINKS_LIST_SQL,
  TAG_DELETE_SQL,
  TAG_INSERT_SQL,
  TAG_UPDATE_SQL,
  TAGS_EXIST_SQL,
  TAGS_LIST_SQL,
  TASK_EXISTS_SQL,
  TASK_TAG_IDS_SQL,
} from "@/lib/server/taskTagSql";

// The owner's task tags and the links between tasks and tags. Talks only to the database.

type WriteProblem = TagNameProblem | "colour-invalid" | "invalid";

export type TaskTagService = {
  list(): Promise<{ tags: TaskTag[]; links: TaskTagLink[] }>;
  add(body: unknown): Promise<{ tag: TaskTag } | { problem: WriteProblem }>;
  change(id: unknown, body: unknown): Promise<{ tag: TaskTag } | { problem: WriteProblem | "not-found" }>;
  remove(id: unknown): Promise<"deleted" | "invalid" | "not-found">;
  setForTask(
    taskId: unknown,
    body: unknown,
  ): Promise<{ tagIds: string[] } | { problem: "invalid" | "not-found" | "tag-not-found" }>;
};

const TAGS_KEY = "task_tags";
const LINKS_KEY = "task_tag_links";
const TASKS_KEY = "tasks";

type StandInTag = { id: string; name: string; key: string; colour: TagColour };

function standInTags(stored: unknown[]): StandInTag[] {
  const tags: StandInTag[] = [];
  for (const element of stored) {
    if (!isObject(element)) continue;
    const { id, name, key, colour } = element;
    if (typeof id === "string" && typeof name === "string" && typeof key === "string" && isTagColour(colour)) {
      tags.push({ id, name, key, colour });
    }
  }
  return tags;
}

function standInLinks(stored: unknown[]): TaskTagLink[] {
  const links: TaskTagLink[] = [];
  for (const element of stored) {
    if (isObject(element) && typeof element.taskId === "string" && typeof element.tagId === "string") {
      links.push({ taskId: element.taskId, tagId: element.tagId });
    }
  }
  return links;
}

function shown(tags: StandInTag[]): TaskTag[] {
  return tags.map((tag) => ({ id: tag.id, name: tag.name, colour: tag.colour }));
}

function checkedId(id: unknown): string | null {
  return typeof id === "string" && LIST_ID_PATTERN.test(id) ? id : null;
}

function isCode(error: unknown, code: string): boolean {
  return typeof error === "object" && error !== null && (error as { code?: unknown }).code === code;
}

// The name and colour of a body, checked for shape, name (against the other tags) and colour, or the problem.
function checkedBody(
  body: unknown,
  tags: readonly TaskTag[],
  selfId?: string,
): { name: string; colour: TagColour } | { problem: WriteProblem } {
  if (!isObject(body) || !hasOnlyKeys(body, ["name", "colour"]) || typeof body.name !== "string") {
    return { problem: "invalid" };
  }
  const name = checkTagName(body.name, tags, selfId);
  if (!name.ok) return { problem: name.problem };
  if (!isTagColour(body.colour)) return { problem: "colour-invalid" };
  return { name: name.name, colour: body.colour };
}

// The shape of a body before any database work: name and colour are checked later against the stored tags.
function shapeOk(body: unknown): boolean {
  return isObject(body) && hasOnlyKeys(body, ["name", "colour"]) && typeof body.name === "string";
}

export function createTaskTagService(): TaskTagService {
  const serialise = standInWriteQueue();

  return {
    async list() {
      return runTags("read", async (setting, path) => {
        if (path !== null) {
          return {
            tags: shown(standInTags(await readStandInList(path, TAGS_KEY))),
            links: standInLinks(await readStandInList(path, LINKS_KEY)),
          };
        }
        const sql = clientFor(setting);
        const tags = await sql.unsafe<TaskTag[]>(TAGS_LIST_SQL);
        const links = await sql.unsafe<TaskTagLink[]>(LINKS_LIST_SQL);
        return {
          tags: [...tags].map((row) => ({ id: row.id, name: row.name, colour: row.colour })),
          links: [...links].map((row) => ({ taskId: row.taskId, tagId: row.tagId })),
        };
      });
    },

    async add(body) {
      if (!shapeOk(body)) return { problem: "invalid" };
      return runTags("write", async (setting, path) => {
        const id = randomUUID();
        if (path !== null) {
          return serialise(async () => {
            const stored = standInTags(await readStandInList(path, TAGS_KEY));
            const checked = checkedBody(body, shown(stored));
            if ("problem" in checked) return checked;
            await writeStandInList(path, TAGS_KEY, [
              ...stored,
              { id, name: checked.name, key: tagKey(checked.name), colour: checked.colour },
            ]);
            return { tag: { id, name: checked.name, colour: checked.colour } };
          });
        }
        const sql = clientFor(setting);
        const current = await sql.unsafe<TaskTag[]>(TAGS_LIST_SQL);
        const checked = checkedBody(body, current);
        if ("problem" in checked) return checked;
        try {
          const rows = await sql.unsafe<TaskTag[]>(TAG_INSERT_SQL, [
            id,
            checked.name,
            tagKey(checked.name),
            checked.colour,
          ]);
          return { tag: { id: rows[0].id, name: rows[0].name, colour: rows[0].colour } };
        } catch (error) {
          if (isCode(error, "23505")) return { problem: "duplicate" as const };
          throw error;
        }
      });
    },

    async change(id, body) {
      const tagId = checkedId(id);
      if (tagId === null || !shapeOk(body)) return { problem: "invalid" };
      return runTags("write", async (setting, path) => {
        if (path !== null) {
          return serialise(async () => {
            const stored = standInTags(await readStandInList(path, TAGS_KEY));
            if (!stored.some((tag) => tag.id === tagId)) return { problem: "not-found" as const };
            const checked = checkedBody(body, shown(stored), tagId);
            if ("problem" in checked) return checked;
            await writeStandInList(
              path,
              TAGS_KEY,
              stored.map((tag) =>
                tag.id === tagId
                  ? { id: tagId, name: checked.name, key: tagKey(checked.name), colour: checked.colour }
                  : tag,
              ),
            );
            return { tag: { id: tagId, name: checked.name, colour: checked.colour } };
          });
        }
        const sql = clientFor(setting);
        const current = await sql.unsafe<TaskTag[]>(TAGS_LIST_SQL);
        if (!current.some((tag) => tag.id === tagId)) return { problem: "not-found" as const };
        const checked = checkedBody(body, current, tagId);
        if ("problem" in checked) return checked;
        try {
          const rows = await sql.unsafe<TaskTag[]>(TAG_UPDATE_SQL, [
            tagId,
            checked.name,
            tagKey(checked.name),
            checked.colour,
          ]);
          if (rows.length === 0) return { problem: "not-found" as const };
          return { tag: { id: rows[0].id, name: rows[0].name, colour: rows[0].colour } };
        } catch (error) {
          if (isCode(error, "23505")) return { problem: "duplicate" as const };
          throw error;
        }
      });
    },

    async remove(id) {
      const tagId = checkedId(id);
      if (tagId === null) return "invalid";
      return runTags("write", async (setting, path) => {
        if (path !== null) {
          return serialise(async () => {
            const stored = standInTags(await readStandInList(path, TAGS_KEY));
            if (!stored.some((tag) => tag.id === tagId)) return "not-found" as const;
            await writeStandInList(
              path,
              TAGS_KEY,
              stored.filter((tag) => tag.id !== tagId),
            );
            const links = await readStandInList(path, LINKS_KEY);
            if (links.some((link) => isObject(link) && link.tagId === tagId)) {
              await writeStandInList(
                path,
                LINKS_KEY,
                links.filter((link) => !(isObject(link) && link.tagId === tagId)),
              );
            }
            return "deleted" as const;
          });
        }
        const rows = await clientFor(setting).unsafe<{ id: string }[]>(TAG_DELETE_SQL, [tagId]);
        return rows.length > 0 ? ("deleted" as const) : ("not-found" as const);
      });
    },

    async setForTask(taskId, body) {
      const id = checkedId(taskId);
      if (id === null) return { problem: "invalid" };
      if (!isObject(body) || !hasOnlyKeys(body, ["tagIds"]) || !Array.isArray(body.tagIds)) {
        return { problem: "invalid" };
      }
      const requested: string[] = [];
      for (const value of body.tagIds) {
        if (typeof value !== "string" || !LIST_ID_PATTERN.test(value)) return { problem: "invalid" };
        if (!requested.includes(value)) requested.push(value);
      }
      return runTags("write", async (setting, path) => {
        if (path !== null) {
          return serialise(async () => {
            const tasks = await readStandInList(path, TASKS_KEY);
            if (!tasks.some((task) => isObject(task) && task.id === id)) return { problem: "not-found" as const };
            const stored = standInTags(await readStandInList(path, TAGS_KEY));
            if (!requested.every((tagId) => stored.some((tag) => tag.id === tagId))) {
              return { problem: "tag-not-found" as const };
            }
            const links = standInLinks(await readStandInList(path, LINKS_KEY));
            const next = [
              ...links.filter((link) => link.taskId !== id),
              ...requested.map((tagId) => ({ taskId: id, tagId })),
            ];
            await writeStandInList(path, LINKS_KEY, next);
            return { tagIds: stored.filter((tag) => requested.includes(tag.id)).map((tag) => tag.id) };
          });
        }
        return clientFor(setting).begin(async (tx) => {
          const task = await tx.unsafe<{ id: string }[]>(TASK_EXISTS_SQL, [id]);
          if (task.length === 0) return { problem: "not-found" as const };
          const found = await tx.unsafe<{ id: string }[]>(TAGS_EXIST_SQL, [requested]);
          if (found.length !== requested.length) return { problem: "tag-not-found" as const };
          try {
            await tx.unsafe(LINKS_DELETE_FOR_TASK_SQL, [id]);
            await tx.unsafe(LINKS_INSERT_SQL, [id, requested]);
          } catch (error) {
            if (isCode(error, "23503")) return { problem: "not-found" as const };
            throw error;
          }
          const rows = await tx.unsafe<{ tagId: string }[]>(TASK_TAG_IDS_SQL, [id]);
          return { tagIds: rows.map((row) => row.tagId) };
        });
      });
    },
  };
}
