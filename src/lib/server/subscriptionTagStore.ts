import "server-only";
import { randomUUID } from "node:crypto";
import { LIST_ID_PATTERN } from "@/lib/admin/list";
import {
  type SubscriptionTag,
  type SubscriptionTagLink,
} from "@/lib/admin/subscriptionTags";
import { checkTagName, tagKey, type TagNameProblem } from "@/lib/admin/taskTags";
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

// The subscriptions table comes first because the tag link references it (its foreign key needs the table to exist).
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

type Setting = Parameters<typeof clientFor>[0];
type Written = { tag: SubscriptionTag } | { problem: "duplicate" | "not-found" };

// The stand-in (a file) and the database each answer the same few questions; these helpers hold that split once.
async function readTags(setting: Setting, path: string | null): Promise<SubscriptionTag[]> {
  if (path !== null) return shown(standInTags(await readStandInList(path, TAGS_KEY)));
  const rows = await clientFor(setting).unsafe<SubscriptionTag[]>(SUBSCRIPTION_TAGS_LIST_SQL);
  return [...rows].map((row) => ({ id: row.id, name: row.name }));
}

// Inserts a new tag; a name taken in between is "duplicate".
async function writeTag(
  setting: Setting,
  path: string | null,
  tag: SubscriptionTag,
): Promise<{ tag: SubscriptionTag } | { problem: "duplicate" }> {
  const key = tagKey(tag.name);
  if (path !== null) {
    const stored = standInTags(await readStandInList(path, TAGS_KEY));
    const entry = { id: tag.id, name: tag.name, key };
    await writeStandInList(path, TAGS_KEY, [...stored, entry]);
    return { tag };
  }
  try {
    const rows = await clientFor(setting).unsafe<SubscriptionTag[]>(SUBSCRIPTION_TAG_INSERT_SQL, [tag.id, tag.name, key]);
    return { tag: { id: rows[0].id, name: rows[0].name } };
  } catch (error) {
    if (isCode(error, "23505")) return { problem: "duplicate" };
    throw error;
  }
}

// Renames a tag; a name taken in between is "duplicate", a tag gone in between "not-found".
async function renameTag(setting: Setting, path: string | null, tag: SubscriptionTag): Promise<Written> {
  const key = tagKey(tag.name);
  if (path !== null) {
    const stored = standInTags(await readStandInList(path, TAGS_KEY));
    await writeStandInList(
      path,
      TAGS_KEY,
      stored.map((one) => (one.id === tag.id ? { id: tag.id, name: tag.name, key } : one)),
    );
    return { tag };
  }
  try {
    const rows = await clientFor(setting).unsafe<SubscriptionTag[]>(SUBSCRIPTION_TAG_UPDATE_SQL, [tag.id, tag.name, key]);
    if (rows.length === 0) return { problem: "not-found" };
    return { tag: { id: rows[0].id, name: rows[0].name } };
  } catch (error) {
    if (isCode(error, "23505")) return { problem: "duplicate" };
    throw error;
  }
}

async function deleteTag(setting: Setting, path: string | null, id: string): Promise<boolean> {
  if (path !== null) {
    const stored = standInTags(await readStandInList(path, TAGS_KEY));
    if (!stored.some((tag) => tag.id === id)) return false;
    await writeStandInList(
      path,
      TAGS_KEY,
      stored.filter((tag) => tag.id !== id),
    );
    return true;
  }
  const rows = await clientFor(setting).unsafe<{ id: string }[]>(SUBSCRIPTION_TAG_DELETE_SQL, [id]);
  return rows.length > 0;
}

async function subscriptionExists(setting: Setting, path: string | null, id: string): Promise<boolean> {
  if (path !== null) return (await standInSubscriptionIds(path)).has(id);
  return (await clientFor(setting).unsafe<{ id: string }[]>(SUBSCRIPTION_EXISTS_SQL, [id])).length > 0;
}

async function tagExists(setting: Setting, path: string | null, id: string): Promise<boolean> {
  if (path !== null) return (await readTags(setting, path)).some((tag) => tag.id === id);
  return (await clientFor(setting).unsafe<{ id: string }[]>(SUBSCRIPTION_TAG_EXISTS_SQL, [id])).length > 0;
}

// Replaces the subscription's link; a null tag clears it. A tag or subscription removed in between is a problem, not a crash.
async function writeLink(
  setting: Setting,
  path: string | null,
  subscriptionId: string,
  tagId: string | null,
): Promise<{ tagId: string | null } | { problem: "not-found" | "tag-not-found" }> {
  if (path !== null) {
    const links = standInLinks(await readStandInList(path, LINKS_KEY)).filter((link) => link.subscriptionId !== subscriptionId);
    await writeStandInList(path, LINKS_KEY, tagId === null ? links : [...links, { subscriptionId, tagId }]);
    return { tagId };
  }
  const sql = clientFor(setting);
  if (tagId === null) {
    await sql.unsafe(SUBSCRIPTION_TAG_LINK_CLEAR_SQL, [subscriptionId]);
    return { tagId: null };
  }
  try {
    const rows = await sql.unsafe<{ tag_id: string }[]>(SUBSCRIPTION_TAG_LINK_SET_SQL, [subscriptionId, tagId]);
    return { tagId: rows[0].tag_id };
  } catch (error) {
    if (!isCode(error, "23503")) throw error;
    const still = await sql.unsafe<{ id: string }[]>(SUBSCRIPTION_EXISTS_SQL, [subscriptionId]);
    return { problem: still.length === 0 ? "not-found" : "tag-not-found" };
  }
}

export function createSubscriptionTagService(): SubscriptionTagService {
  const serialise = standInWriteQueue();
  // The stand-in's read-check-write runs one at a time; the database needs no queue.
  const exclusive = <T>(path: string | null, work: () => Promise<T>): Promise<T> =>
    path !== null ? serialise(work) : work();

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
      return runTags("write", (setting, path) =>
        exclusive(path, async () => {
          const checked = checkTagName(body.name, await readTags(setting, path));
          if (!checked.ok) return { problem: checked.problem };
          return writeTag(setting, path, { id: randomUUID(), name: checked.name });
        }),
      );
    },

    async change(id, body) {
      const tagId = checkedId(id);
      if (tagId === null || !shapeOk(body)) return { problem: "invalid" };
      return runTags("write", (setting, path) =>
        exclusive(path, async () => {
          const current = await readTags(setting, path);
          if (!current.some((tag) => tag.id === tagId)) return { problem: "not-found" as const };
          const checked = checkTagName(body.name, current, tagId);
          if (!checked.ok) return { problem: checked.problem };
          return renameTag(setting, path, { id: tagId, name: checked.name });
        }),
      );
    },

    async remove(id) {
      const tagId = checkedId(id);
      if (tagId === null) return "invalid";
      return runTags("write", (setting, path) =>
        exclusive(path, async () => {
          return (await deleteTag(setting, path, tagId)) ? ("deleted" as const) : ("not-found" as const);
        }),
      );
    },

    async setTag(subscriptionId, body) {
      const id = checkedId(subscriptionId);
      if (id === null || !isObject(body) || !hasOnlyKeys(body, ["tagId"])) return { problem: "invalid" };
      const tagId = body.tagId === null ? null : checkedId(body.tagId);
      if (body.tagId !== null && tagId === null) return { problem: "invalid" };
      return runTags("write", (setting, path) =>
        exclusive(path, async () => {
          // The stand-in has no foreign keys, so it checks first; on the database a missing subscription or tag is the
          // 23503 that writeLink maps (a clear has no key to fail, so it still checks the subscription).
          if (path !== null || tagId === null) {
            if (!(await subscriptionExists(setting, path, id))) return { problem: "not-found" as const };
          }
          if (path !== null && tagId !== null && !(await tagExists(setting, path, tagId))) {
            return { problem: "tag-not-found" as const };
          }
          return writeLink(setting, path, id, tagId);
        }),
      );
    },
  };
}
