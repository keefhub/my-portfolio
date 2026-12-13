import "server-only";
import { randomUUID } from "node:crypto";
import { LIST_ID_PATTERN } from "@/lib/admin/list";
import {
  checkSubscriptionTagName,
  type SubscriptionTag,
  type SubscriptionTagLink,
} from "@/lib/admin/subscriptionTags";
import { tagKey, type TagNameProblem } from "@/lib/admin/taskTags";
import { hasOnlyKeys, isObject } from "@/lib/admin/wire";
import { clientFor, ownSchemaRunner, standInWriteQueue } from "@/lib/server/database";
import { readStandInList, writeStandInList } from "@/lib/server/standin";
import {
  SUBSCRIPTION_TAG_DELETE_SQL,
  SUBSCRIPTION_TAG_INSERT_SQL,
  SUBSCRIPTION_TAG_SCHEMA_STATEMENTS,
  SUBSCRIPTION_TAG_UPDATE_SQL,
  SUBSCRIPTION_TAGS_LIST_SQL,
} from "@/lib/server/subscriptionTagSql";

// The owner's subscription tags. Talks only to the database.

export type SubscriptionTagService = {
  list(): Promise<{ tags: SubscriptionTag[]; links: SubscriptionTagLink[] }>;
  add(body: unknown): Promise<{ tag: SubscriptionTag } | { problem: TagNameProblem | "invalid" }>;
  change(
    id: unknown,
    body: unknown,
  ): Promise<{ tag: SubscriptionTag } | { problem: TagNameProblem | "invalid" | "not-found" }>;
  remove(id: unknown): Promise<"deleted" | "invalid" | "not-found">;
};

const TAGS_KEY = "subscription_tags";

const runTags = ownSchemaRunner({
  step: "subscriptionTags",
  statements: SUBSCRIPTION_TAG_SCHEMA_STATEMENTS,
  marker: "subscriptionTagsUnreachable",
  message: "The subscription tag storage is unavailable.",
  code: "SUBSCRIPTION_TAGS",
});

type StandInTag = { id: string; name: string; key: string };

function standInTags(stored: unknown[]): StandInTag[] {
  const tags: StandInTag[] = [];
  for (const element of stored) {
    if (!isObject(element)) continue;
    const { id, name, key } = element;
    if (typeof id === "string" && typeof name === "string" && typeof key === "string") tags.push({ id, name, key });
  }
  return tags;
}

function shown(tags: StandInTag[]): SubscriptionTag[] {
  return tags.map((tag) => ({ id: tag.id, name: tag.name }));
}

function checkedId(id: unknown): string | null {
  return typeof id === "string" && LIST_ID_PATTERN.test(id) ? id : null;
}

function shapeOk(body: unknown): body is { name: string } {
  return isObject(body) && hasOnlyKeys(body, ["name"]) && typeof body.name === "string";
}

function isCode(error: unknown, code: string): boolean {
  return typeof error === "object" && error !== null && (error as { code?: unknown }).code === code;
}

export function createSubscriptionTagService(): SubscriptionTagService {
  const serialise = standInWriteQueue();

  return {
    async list() {
      return runTags("read", async (setting, path) => {
        if (path !== null) {
          return { tags: shown(standInTags(await readStandInList(path, TAGS_KEY))), links: [] };
        }
        const rows = await clientFor(setting).unsafe<SubscriptionTag[]>(SUBSCRIPTION_TAGS_LIST_SQL);
        return { tags: [...rows].map((row) => ({ id: row.id, name: row.name })), links: [] };
      });
    },

    async add(body) {
      if (!shapeOk(body)) return { problem: "invalid" };
      return runTags("write", async (setting, path) => {
        const id = randomUUID();
        if (path !== null) {
          return serialise(async () => {
            const stored = standInTags(await readStandInList(path, TAGS_KEY));
            const checked = checkSubscriptionTagName(body.name, shown(stored));
            if (!checked.ok) return { problem: checked.problem };
            await writeStandInList(path, TAGS_KEY, [...stored, { id, name: checked.name, key: tagKey(checked.name) }]);
            return { tag: { id, name: checked.name } };
          });
        }
        const sql = clientFor(setting);
        const current = await sql.unsafe<SubscriptionTag[]>(SUBSCRIPTION_TAGS_LIST_SQL);
        const checked = checkSubscriptionTagName(body.name, current);
        if (!checked.ok) return { problem: checked.problem };
        try {
          const rows = await sql.unsafe<SubscriptionTag[]>(SUBSCRIPTION_TAG_INSERT_SQL, [
            id,
            checked.name,
            tagKey(checked.name),
          ]);
          return { tag: { id: rows[0].id, name: rows[0].name } };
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
            const checked = checkSubscriptionTagName(body.name, shown(stored), tagId);
            if (!checked.ok) return { problem: checked.problem };
            await writeStandInList(
              path,
              TAGS_KEY,
              stored.map((tag) => (tag.id === tagId ? { id: tagId, name: checked.name, key: tagKey(checked.name) } : tag)),
            );
            return { tag: { id: tagId, name: checked.name } };
          });
        }
        const sql = clientFor(setting);
        const current = await sql.unsafe<SubscriptionTag[]>(SUBSCRIPTION_TAGS_LIST_SQL);
        if (!current.some((tag) => tag.id === tagId)) return { problem: "not-found" as const };
        const checked = checkSubscriptionTagName(body.name, current, tagId);
        if (!checked.ok) return { problem: checked.problem };
        try {
          const rows = await sql.unsafe<SubscriptionTag[]>(SUBSCRIPTION_TAG_UPDATE_SQL, [
            tagId,
            checked.name,
            tagKey(checked.name),
          ]);
          if (rows.length === 0) return { problem: "not-found" as const };
          return { tag: { id: rows[0].id, name: rows[0].name } };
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
            return "deleted" as const;
          });
        }
        const rows = await clientFor(setting).unsafe<{ id: string }[]>(SUBSCRIPTION_TAG_DELETE_SQL, [tagId]);
        return rows.length > 0 ? ("deleted" as const) : ("not-found" as const);
      });
    },
  };
}
