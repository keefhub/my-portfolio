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
import { SUBSCRIPTION_SCHEMA_STATEMENTS } from "@/lib/server/subscriptionSql";
import {
  SUBSCRIPTION_EXISTS_SQL,
  SUBSCRIPTION_TAG_DELETE_SQL,
  SUBSCRIPTION_TAG_EXISTS_SQL,
  SUBSCRIPTION_TAG_LINK_CLEAR_SQL,
  SUBSCRIPTION_TAG_LINK_SCHEMA_STATEMENTS,
  SUBSCRIPTION_TAG_LINK_SET_SQL,
  SUBSCRIPTION_TAG_LINKS_LIST_SQL,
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
  setTag(
    subscriptionId: unknown,
    body: unknown,
  ): Promise<{ tagId: string | null } | { problem: "invalid" | "not-found" | "tag-not-found" }>;
};

const TAGS_KEY = "subscription_tags";
const LINKS_KEY = "subscription_tag_links";
const SUBSCRIPTIONS_KEY = "subscriptions";

const runTags = ownSchemaRunner({
  step: "subscriptionTags",
  statements: [
    ...SUBSCRIPTION_SCHEMA_STATEMENTS,
    ...SUBSCRIPTION_TAG_SCHEMA_STATEMENTS,
    ...SUBSCRIPTION_TAG_LINK_SCHEMA_STATEMENTS,
  ],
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

function standInLinks(stored: unknown[]): SubscriptionTagLink[] {
  const links: SubscriptionTagLink[] = [];
  for (const element of stored) {
    if (!isObject(element)) continue;
    const { subscriptionId, tagId } = element;
    if (typeof subscriptionId === "string" && typeof tagId === "string") links.push({ subscriptionId, tagId });
  }
  return links;
}

async function standInSubscriptionIds(path: string): Promise<Set<string>> {
  const ids = new Set<string>();
  for (const element of await readStandInList(path, SUBSCRIPTIONS_KEY)) {
    if (isObject(element) && typeof element.id === "string") ids.add(element.id);
  }
  return ids;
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
          const tags = shown(standInTags(await readStandInList(path, TAGS_KEY)));
          const tagIds = new Set(tags.map((tag) => tag.id));
          const subscriptionIds = await standInSubscriptionIds(path);
          const links = standInLinks(await readStandInList(path, LINKS_KEY)).filter(
            (link) => tagIds.has(link.tagId) && subscriptionIds.has(link.subscriptionId),
          );
          return { tags, links };
        }
        const sql = clientFor(setting);
        const rows = await sql.unsafe<SubscriptionTag[]>(SUBSCRIPTION_TAGS_LIST_SQL);
        const links = await sql.unsafe<SubscriptionTagLink[]>(SUBSCRIPTION_TAG_LINKS_LIST_SQL);
        return {
          tags: [...rows].map((row) => ({ id: row.id, name: row.name })),
          links: [...links].map((row) => ({ subscriptionId: row.subscriptionId, tagId: row.tagId })),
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

    async setTag(subscriptionId, body) {
      const id = checkedId(subscriptionId);
      if (id === null || !isObject(body) || !hasOnlyKeys(body, ["tagId"])) return { problem: "invalid" };
      const tagId = body.tagId === null ? null : checkedId(body.tagId);
      if (body.tagId !== null && tagId === null) return { problem: "invalid" };
      return runTags("write", async (setting, path) => {
        if (path !== null) {
          return serialise(async () => {
            if (!(await standInSubscriptionIds(path)).has(id)) return { problem: "not-found" as const };
            const links = standInLinks(await readStandInList(path, LINKS_KEY)).filter((link) => link.subscriptionId !== id);
            if (tagId === null) {
              await writeStandInList(path, LINKS_KEY, links);
              return { tagId: null };
            }
            if (!standInTags(await readStandInList(path, TAGS_KEY)).some((tag) => tag.id === tagId)) {
              return { problem: "tag-not-found" as const };
            }
            await writeStandInList(path, LINKS_KEY, [...links, { subscriptionId: id, tagId }]);
            return { tagId };
          });
        }
        const sql = clientFor(setting);
        if ((await sql.unsafe<{ id: string }[]>(SUBSCRIPTION_EXISTS_SQL, [id])).length === 0) {
          return { problem: "not-found" as const };
        }
        if (tagId === null) {
          await sql.unsafe(SUBSCRIPTION_TAG_LINK_CLEAR_SQL, [id]);
          return { tagId: null };
        }
        if ((await sql.unsafe<{ id: string }[]>(SUBSCRIPTION_TAG_EXISTS_SQL, [tagId])).length === 0) {
          return { problem: "tag-not-found" as const };
        }
        try {
          const rows = await sql.unsafe<{ tag_id: string }[]>(SUBSCRIPTION_TAG_LINK_SET_SQL, [id, tagId]);
          return { tagId: rows[0].tag_id };
        } catch (error) {
          if (!isCode(error, "23503")) throw error;
          const still = await sql.unsafe<{ id: string }[]>(SUBSCRIPTION_EXISTS_SQL, [id]);
          return { problem: still.length === 0 ? ("not-found" as const) : ("tag-not-found" as const) };
        }
      });
    },
  };
}
