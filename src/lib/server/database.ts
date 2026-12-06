import "server-only";
import postgres from "postgres";
import { PROFILE_DOC_ID, type ProfileContent } from "@/lib/admin/profile";
import { databaseLogLine, type DatabaseOperation } from "@/lib/admin/dblog";
import { READ_PROFILE_SQL, SCHEMA_STATEMENTS } from "@/lib/server/sql";
import {
  DELETE_IMAGE_SQL,
  IMAGE_EXISTS_SQL,
  IMAGE_SCHEMA_STATEMENTS,
  INSERT_IMAGE_SQL,
  LIST_IMAGES_SQL,
} from "@/lib/server/imageSql";
import { LIST_TABLES, listReadSql, listReorderSql, listSchemaStatements, type ListTable } from "@/lib/server/listSql";
import {
  HISTORY_LIMIT,
  HISTORY_SCHEMA_STATEMENTS,
  listDeleteVersionedSql,
  listInsertVersionedSql,
  listUpdateVersionedSql,
  NOTE_DELETE_VERSIONED_SQL,
  NOTE_INSERT_VERSIONED_SQL,
  NOTE_UPDATE_VERSIONED_SQL,
  POST_DELETE_VERSIONED_SQL,
  POST_INSERT_VERSIONED_SQL,
  POST_UPDATE_VERSIONED_SQL,
  PROFILE_HISTORY_ITEM,
  PROFILE_WRITE_VERSIONED_SQL,
  READ_VERSIONS_SQL,
  type HistoryKind,
} from "@/lib/server/historySql";
import { NOTE_LIST_SQL, NOTE_READ_ONE_SQL, NOTE_SCHEMA_STATEMENTS } from "@/lib/server/noteSql";
import {
  NOTE_PARTS_DELETE_SQL,
  NOTE_PARTS_GUARD_SQL,
  NOTE_MATCHES_SQL,
  NOTE_PARTS_INSERT_SQL,
  NOTE_SEARCH_SCHEMA_STATEMENTS,
  NOTE_SEARCH_STATES_SQL,
  POST_PARTS_DELETE_SQL,
  POST_PARTS_INSERT_SQL,
  POST_PARTS_ORPHANS_SQL,
  POST_SEARCH_SCHEMA_STATEMENTS,
  POST_SEARCH_STATES_SQL,
} from "@/lib/server/noteSearchSql";
import { noteHashOf } from "@/lib/server/noteParts";
import {
  POST_READ_ALL_SQL,
  POST_READ_ONE_PUBLISHED_SQL,
  POST_READ_ONE_SQL,
  POST_READ_PUBLISHED_SQL,
  POST_SCHEMA_STATEMENTS,
} from "@/lib/server/postSql";
import {
  listChangedSql,
  POST_CHANGED_SQL,
  PROFILE_CHANGED_SQL,
  PUBLISH_SCHEMA_STATEMENTS,
  PUBLISH_STATE_ID,
  READ_PUBLISH_TIME_SQL,
  WRITE_PUBLISH_TIME_SQL,
} from "@/lib/server/publishSql";
import {
  readStandIn,
  readStandInImages,
  readStandInHistory,
  readStandInList,
  readStandInValue,
  standInPath,
  writeStandIn,
  writeStandInImages,
  writeStandInList,
  writeStandInValue,
} from "@/lib/server/standin";
import { USAGE_READ_SQL, USAGE_RECORD_SQL, USAGE_SCHEMA_STATEMENTS } from "@/lib/server/usageSql";

export class DatabaseUnavailableError extends Error {
  constructor() {
    super("The database is unavailable.");
    this.name = "DatabaseUnavailableError";
  }
}

type Client = ReturnType<typeof postgres>;

let clientSetting: string | null = null;
let client: Client | null = null;
let schemaSetting: string | null = null;
let schemaReady: Promise<void> | null = null;

// The Vercel Supabase integration's POSTGRES_URL ends in options such as
// "?sslmode=require&supa=base-pooler.x"; the driver would send unknown ones to
// the server as startup parameters. TLS is forced below, so the query is dropped.
function withoutQuery(setting: string): string {
  const query = setting.indexOf("?", setting.lastIndexOf("@") + 1);
  return query === -1 ? setting : setting.slice(0, query);
}

function clientFor(setting: string): Client {
  if (client === null || clientSetting !== setting) {
    client = postgres(withoutQuery(setting), {
      max: 1,
      connect_timeout: 5,
      query_timeout: 8,
      idle_timeout: 20,
      prepare: false,
      max_pipeline: 1,
      ssl: "require",
      onnotice: false,
    });
    clientSetting = setting;
  }
  return client;
}

// Several build workers (or server instances) can create the tables at the same
// moment. "create table if not exists" is not safe against that race: the loser
// fails with a duplicate error (23505 on the type catalogue, 42P07, 42710) even
// though the table now exists. The schema statements are all idempotent DDL, so
// the loser waits for the winner to commit and runs the statement again.
const SCHEMA_RACE_CODES = new Set(["23505", "42P07", "42710"]);

async function runSchemaStatement(sql: Client, statement: string): Promise<void> {
  for (let attempt = 1; ; attempt++) {
    try {
      await sql.unsafe(statement);
      return;
    } catch (error) {
      const code = (error as { code?: unknown } | null)?.code;
      if (attempt >= 4 || typeof code !== "string" || !SCHEMA_RACE_CODES.has(code)) throw error;
      await new Promise((resolve) => setTimeout(resolve, 150 * attempt));
    }
  }
}

async function ensureSchema(setting: string, sql: Client): Promise<void> {
  if (schemaReady === null || schemaSetting !== setting) {
    const attempt = (async () => {
      for (const statement of SCHEMA_STATEMENTS) {
        await runSchemaStatement(sql, statement);
      }
      for (const statement of IMAGE_SCHEMA_STATEMENTS) {
        await runSchemaStatement(sql, statement);
      }
      for (const table of LIST_TABLES) {
        for (const statement of listSchemaStatements(table)) {
          await runSchemaStatement(sql, statement);
        }
      }
      for (const statement of POST_SCHEMA_STATEMENTS) {
        await runSchemaStatement(sql, statement);
      }
      for (const statement of PUBLISH_SCHEMA_STATEMENTS) {
        await runSchemaStatement(sql, statement);
      }
      for (const statement of HISTORY_SCHEMA_STATEMENTS) {
        await runSchemaStatement(sql, statement);
      }
      for (const statement of NOTE_SCHEMA_STATEMENTS) {
        await runSchemaStatement(sql, statement);
      }
    })();
    schemaReady = attempt;
    schemaSetting = setting;
    attempt.catch(() => {
      if (schemaReady === attempt) {
        schemaReady = null;
        schemaSetting = null;
      }
    });
  }
  return schemaReady;
}

async function run<T>(operation: "read" | "write", work: (setting: string, path: string | null) => Promise<T>): Promise<T> {
  let stage: DatabaseOperation = operation;
  try {
    const setting = process.env.POSTGRES_URL;
    const path = standInPath(setting);
    if (path !== null) return await work(setting as string, path);
    if (typeof setting !== "string" || setting.trim() === "" || setting.startsWith("stand-in:")) {
      throw new Error("The database setting is missing.");
    }
    const sql = clientFor(setting);
    stage = "schema";
    await ensureSchema(setting, sql);
    stage = operation;
    return await work(setting, null);
  } catch (error) {
    const line = databaseLogLine(stage, error);
    console.error(line);
    throw new DatabaseUnavailableError();
  }
}

// The vector extension and the parts table have their own first-use step, run only by the two search record
// functions below, so a failure here cannot reach any other database call.
let searchSchemaSetting: string | null = null;
let searchSchemaReady: Promise<void> | null = null;

async function ensureNoteSearchSchema(setting: string, sql: Client): Promise<void> {
  if (searchSchemaReady === null || searchSchemaSetting !== setting) {
    const attempt = (async () => {
      for (const statement of NOTE_SEARCH_SCHEMA_STATEMENTS) {
        await runSchemaStatement(sql, statement);
      }
      for (const statement of POST_SEARCH_SCHEMA_STATEMENTS) {
        await runSchemaStatement(sql, statement);
      }
    })();
    searchSchemaReady = attempt;
    searchSchemaSetting = setting;
    attempt.catch(() => {
      if (searchSchemaReady === attempt) {
        searchSchemaReady = null;
        searchSchemaSetting = null;
      }
    });
  }
  return searchSchemaReady;
}

async function runSearch<T>(
  operation: "read" | "write",
  work: (setting: string, path: string | null) => Promise<T>,
): Promise<T> {
  return run(operation, async (setting, path) => {
    if (path !== null) {
      if ((await readStandInValue(path, "searchUnreachable")) === true) {
        throw Object.assign(new Error("The search storage is unavailable."), { code: "SEARCH" });
      }
      return work(setting, path);
    }
    await ensureNoteSearchSchema(setting, clientFor(setting));
    return work(setting, null);
  });
}

// The usage counts table has its own first-use step, run only by the two usage functions below, so a failure here
// cannot reach any other database call.
let usageSchemaSetting: string | null = null;
let usageSchemaReady: Promise<void> | null = null;

async function ensureUsageSchema(setting: string, sql: Client): Promise<void> {
  if (usageSchemaReady === null || usageSchemaSetting !== setting) {
    const attempt = (async () => {
      for (const statement of USAGE_SCHEMA_STATEMENTS) {
        await runSchemaStatement(sql, statement);
      }
    })();
    usageSchemaReady = attempt;
    usageSchemaSetting = setting;
    attempt.catch(() => {
      if (usageSchemaReady === attempt) {
        usageSchemaReady = null;
        usageSchemaSetting = null;
      }
    });
  }
  return usageSchemaReady;
}

async function runUsage<T>(
  operation: "read" | "write",
  work: (setting: string, path: string | null) => Promise<T>,
): Promise<T> {
  return run(operation, async (setting, path) => {
    if (path !== null) {
      if ((await readStandInValue(path, "usageUnreachable")) === true) {
        throw Object.assign(new Error("The usage storage is unavailable."), { code: "USAGE" });
      }
      return work(setting, path);
    }
    await ensureUsageSchema(setting, clientFor(setting));
    return work(setting, null);
  });
}

export type UsageKind = "question" | "study";
export type UsageSums = Record<UsageKind, { today: number; month: number }>;

const USAGE_KEY = "usage_counts";
const USAGE_DAY_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const USAGE_DELAY_CAP_MS = 30000;

function isUsageKind(value: unknown): value is UsageKind {
  return value === "question" || value === "study";
}

function usageDays(now: Date): { day: string; monthStart: string } {
  const day = now.toISOString().slice(0, 10);
  return { day, monthStart: day.slice(0, 8) + "01" };
}

type UsageElement = { day: string; kind: UsageKind; uses: number };

function validUsageElement(element: unknown): UsageElement | null {
  if (typeof element !== "object" || element === null || Array.isArray(element)) return null;
  const { day, kind, uses } = element as Record<string, unknown>;
  if (typeof day !== "string" || !USAGE_DAY_PATTERN.test(day)) return null;
  if (!isUsageKind(kind)) return null;
  if (typeof uses !== "number" || !Number.isSafeInteger(uses) || uses < 0) return null;
  return { day, kind, uses };
}

async function standInUsageNow(path: string): Promise<Date> {
  const value = await readStandInValue(path, "usageNow");
  if (typeof value === "string") {
    const parsed = Date.parse(value);
    if (Number.isFinite(parsed)) return new Date(parsed);
  }
  return new Date();
}

let standInUsageWrites: Promise<unknown> = Promise.resolve();

function serialiseUsageWrite<T>(work: () => Promise<T>): Promise<T> {
  const next = standInUsageWrites.then(work, work);
  standInUsageWrites = next.catch(() => undefined);
  return next;
}

export async function recordUsage(kind: UsageKind): Promise<void> {
  await runUsage("write", async (setting, path) => {
    if (path !== null) {
      const delay = await readStandInValue(path, "usageDelayMs");
      if (typeof delay === "number" && Number.isFinite(delay) && delay > 0) {
        await new Promise((resolve) => setTimeout(resolve, Math.min(delay, USAGE_DELAY_CAP_MS)));
      }
      const usageFile = path + ".usage.json";
      await serialiseUsageWrite(async () => {
        const { day } = usageDays(await standInUsageNow(path));
        const stored = await readStandInList(usageFile, USAGE_KEY);
        const index = stored.findIndex((element) => {
          const valid = validUsageElement(element);
          return valid !== null && valid.day === day && valid.kind === kind;
        });
        if (index === -1) {
          await writeStandInList(usageFile, USAGE_KEY, [...stored, { day, kind, uses: 1 }]);
          return;
        }
        const current = validUsageElement(stored[index]) as UsageElement;
        const uses = current.uses + 1;
        if (!Number.isSafeInteger(uses)) throw new Error("The usage count is out of range.");
        const next = [...stored];
        next[index] = { ...(stored[index] as Record<string, unknown>), uses };
        await writeStandInList(usageFile, USAGE_KEY, next);
      });
      return;
    }
    const { day } = usageDays(new Date());
    await clientFor(setting).unsafe(USAGE_RECORD_SQL, [day, kind]);
  });
}

function usageNumber(value: unknown): number {
  if (typeof value !== "string" || !/^\d+$/.test(value)) throw new Error("The usage count is not a whole number.");
  const number = Number(value);
  if (!Number.isSafeInteger(number)) throw new Error("The usage count is out of range.");
  return number;
}

export async function readUsageSums(): Promise<UsageSums> {
  return runUsage("read", async (setting, path) => {
    const sums: UsageSums = { question: { today: 0, month: 0 }, study: { today: 0, month: 0 } };
    if (path !== null) {
      const { day: today, monthStart } = usageDays(await standInUsageNow(path));
      for (const element of await readStandInList(path + ".usage.json", USAGE_KEY)) {
        const valid = validUsageElement(element);
        if (valid === null || valid.day < monthStart || valid.day > today) continue;
        sums[valid.kind].month += valid.uses;
        if (valid.day === today) sums[valid.kind].today += valid.uses;
      }
      for (const kind of ["question", "study"] as const) {
        if (!Number.isSafeInteger(sums[kind].today) || !Number.isSafeInteger(sums[kind].month)) {
          throw new Error("The usage count is out of range.");
        }
      }
      return sums;
    }
    const { day, monthStart } = usageDays(new Date());
    const rows = await clientFor(setting).unsafe(USAGE_READ_SQL, [day, monthStart]);
    for (const row of rows) {
      const { kind, today, month } = row as unknown as { kind: unknown; today: unknown; month: unknown };
      if (!isUsageKind(kind)) continue;
      sums[kind] = { today: usageNumber(today), month: usageNumber(month) };
    }
    return sums;
  });
}

export async function readProfileRecord(): Promise<unknown | null> {
  return run("read", async (setting, path) => {
    if (path !== null) return readStandIn(path);
    const rows = await clientFor(setting).unsafe(READ_PROFILE_SQL, [PROFILE_DOC_ID]);
    return rows.length === 0 ? null : (rows[0] as unknown as { data: unknown }).data;
  });
}

export async function writeProfileRecord(content: ProfileContent): Promise<void> {
  await run("write", async (setting, path) => {
    if (path !== null) {
      const stored = await readStandIn(path);
      const versions = versionsAfter(
        await readStandInHistory(path, "profile", PROFILE_HISTORY_ITEM),
        content,
        undefined,
        stored === null ? null : { data: stored },
      );
      await writeStandIn(path, content, versions ?? undefined);
      return;
    }
    await clientFor(setting).unsafe(PROFILE_WRITE_VERSIONED_SQL, [PROFILE_DOC_ID, JSON.stringify(content)]);
  });
}

export type StoredImage = { id: string; name: string; contentType: string; size: number };

function asStoredImage(value: unknown): StoredImage | null {
  if (typeof value !== "object" || value === null) return null;
  const item = value as Record<string, unknown>;
  if (
    typeof item.id !== "string" ||
    typeof item.name !== "string" ||
    typeof item.contentType !== "string" ||
    typeof item.size !== "number"
  ) {
    return null;
  }
  return { id: item.id, name: item.name, contentType: item.contentType, size: item.size };
}

export async function listImageRecords(): Promise<StoredImage[]> {
  return run("read", async (setting, path) => {
    if (path !== null) {
      const stored = await readStandInImages(path);
      const records: StoredImage[] = [];
      for (const element of stored) {
        const record = asStoredImage(element);
        if (record !== null) records.push(record);
      }
      return records;
    }
    const rows = await clientFor(setting).unsafe(LIST_IMAGES_SQL);
    return rows.map((row) => {
      const item = row as unknown as { id: string; name: string; content_type: string; size: number | string };
      return { id: item.id, name: item.name, contentType: item.content_type, size: Number(item.size) };
    });
  });
}

export async function imageRecordExists(id: string): Promise<boolean> {
  return run("read", async (setting, path) => {
    if (path !== null) {
      const stored = await readStandInImages(path);
      return stored.some((element) => asStoredImage(element)?.id === id);
    }
    const rows = await clientFor(setting).unsafe(IMAGE_EXISTS_SQL, [id]);
    return rows.length > 0;
  });
}

export async function insertImageRecord(record: StoredImage): Promise<void> {
  await run("write", async (setting, path) => {
    if (path !== null) {
      const stored = await readStandInImages(path);
      if (stored.some((element) => asStoredImage(element)?.id === record.id)) return;
      await writeStandInImages(path, [record, ...stored]);
      return;
    }
    await clientFor(setting).unsafe(INSERT_IMAGE_SQL, [record.id, record.name, record.contentType, record.size]);
  });
}

export async function deleteImageRecord(id: string): Promise<boolean> {
  return run("write", async (setting, path) => {
    if (path !== null) {
      const stored = await readStandInImages(path);
      const kept = stored.filter((element) => asStoredImage(element)?.id !== id);
      if (kept.length === stored.length) return false;
      await writeStandInImages(path, kept);
      return true;
    }
    const rows = await clientFor(setting).unsafe(DELETE_IMAGE_SQL, [id]);
    return rows.length > 0;
  });
}

export type StoredVersion = { id: string; savedAt: string; status: "draft" | "published" | null; data: unknown };

type StandInVersion = { id: string; savedAt: string; status?: "draft" | "published"; data: unknown };

function asStandInVersion(value: unknown): StandInVersion | null {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return null;
  const item = value as Record<string, unknown>;
  if (typeof item.id !== "string" || typeof item.savedAt !== "string" || !("data" in item)) return null;
  const version: StandInVersion = { id: item.id, savedAt: item.savedAt, data: item.data };
  if (item.status === "draft" || item.status === "published") version.status = item.status;
  return version;
}

// The versions to store after a write, or null when the content is unchanged. `before` is the element as stored
// just before the write; it is compared only when the item has no version yet.
function sameStoredJson(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (Array.isArray(a) || Array.isArray(b)) {
    if (!Array.isArray(a) || !Array.isArray(b)) return false;
    if (a.length !== b.length) return false;
    for (let i = 0; i < a.length; i += 1) {
      if (!sameStoredJson(a[i], b[i])) return false;
    }
    return true;
  }
  if (typeof a === "object" && a !== null && typeof b === "object" && b !== null) {
    const x = a as Record<string, unknown>;
    const y = b as Record<string, unknown>;
    const keys = Object.keys(x);
    if (keys.length !== Object.keys(y).length) return false;
    for (const key of keys) {
      if (!Object.prototype.hasOwnProperty.call(y, key)) return false;
      if (!sameStoredJson(x[key], y[key])) return false;
    }
    return true;
  }
  return false;
}

function versionsAfter(
  stored: unknown[],
  data: unknown,
  status: "draft" | "published" | undefined,
  before: { data: unknown; status?: "draft" | "published" } | null,
): unknown[] | null {
  const latest = stored.length > 0 ? asStandInVersion(stored[stored.length - 1]) : null;
  const baseline = latest !== null ? { data: latest.data, status: latest.status } : before;
  if (baseline !== null && sameStoredJson(baseline.data, data) && baseline.status === status) return null;
  let top = 0;
  for (const element of stored) {
    const id = Number.parseInt(asStandInVersion(element)?.id ?? "", 10);
    if (Number.isFinite(id) && id > top) top = id;
  }
  const added: StandInVersion = { id: String(top + 1), savedAt: new Date().toISOString(), data };
  if (status !== undefined) added.status = status;
  return [...stored, added].slice(-HISTORY_LIMIT);
}

export async function readVersions(kind: HistoryKind, itemId: string): Promise<StoredVersion[]> {
  return run("read", async (setting, path) => {
    if (path !== null) {
      const versions: StoredVersion[] = [];
      for (const element of await readStandInHistory(path, kind, itemId)) {
        const version = asStandInVersion(element);
        if (version === null) continue;
        versions.push({ id: version.id, savedAt: version.savedAt, status: version.status ?? null, data: version.data });
      }
      return versions.reverse();
    }
    const rows = await clientFor(setting).unsafe(READ_VERSIONS_SQL, [kind, itemId]);
    return rows.map((row) => {
      const item = row as unknown as { id: string; saved_at: string | number | Date; status: string | null; data: unknown };
      return {
        id: item.id,
        savedAt: new Date(item.saved_at).toISOString(),
        status: item.status === "draft" || item.status === "published" ? item.status : null,
        data: item.data,
      };
    });
  });
}

export type StoredListRecord = { id: string; position: number; data: unknown };

function asStoredListRecord(value: unknown): StoredListRecord | null {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return null;
  const item = value as Record<string, unknown>;
  if (typeof item.id !== "string" || typeof item.position !== "number" || !Number.isFinite(item.position)) {
    return null;
  }
  return { id: item.id, position: item.position, data: item.data === undefined ? null : item.data };
}

function validListElements(stored: unknown[]): StoredListRecord[] {
  const records: StoredListRecord[] = [];
  for (const element of stored) {
    const record = asStoredListRecord(element);
    if (record !== null) records.push(record);
  }
  return records;
}

export async function readListRecords(table: ListTable): Promise<StoredListRecord[]> {
  return run("read", async (setting, path) => {
    if (path !== null) {
      const records = validListElements(await readStandInList(path, table));
      return records
        .map((record, index) => ({ record, index }))
        .sort((a, b) => a.record.position - b.record.position || a.index - b.index)
        .map((item) => item.record);
    }
    const rows = await clientFor(setting).unsafe(listReadSql(table));
    return rows.map((row) => {
      const item = row as unknown as { id: string; position: number | string; data: unknown };
      return { id: item.id, position: Number(item.position), data: item.data };
    });
  });
}

export async function insertListRecord(table: ListTable, record: StoredListRecord): Promise<void> {
  await run("write", async (setting, path) => {
    if (path !== null) {
      const stored = await readStandInList(path, table);
      const versions = versionsAfter(await readStandInHistory(path, table, record.id), record.data, undefined, null);
      await writeStandInList(
        path,
        table,
        [...stored, { id: record.id, position: record.position, data: record.data }],
        { stamp: [record.id], history: versions === null ? undefined : { id: record.id, versions } },
      );
      return;
    }
    await clientFor(setting).unsafe(listInsertVersionedSql(table), [record.id, record.position, JSON.stringify(record.data)]);
  });
}

export async function updateListRecord(table: ListTable, id: string, data: unknown): Promise<boolean> {
  return run("write", async (setting, path) => {
    if (path !== null) {
      const stored = await readStandInList(path, table);
      let found = false;
      let before: unknown = null;
      const next = stored.map((element) => {
        const record = asStoredListRecord(element);
        if (record === null || record.id !== id) return element;
        found = true;
        before = record.data;
        return { ...(element as Record<string, unknown>), data };
      });
      if (!found) return false;
      const versions = versionsAfter(await readStandInHistory(path, table, id), data, undefined, { data: before });
      await writeStandInList(path, table, next, {
        stamp: [id],
        history: versions === null ? undefined : { id, versions },
      });
      return true;
    }
    const rows = await clientFor(setting).unsafe(listUpdateVersionedSql(table), [id, JSON.stringify(data)]);
    return rows.length > 0;
  });
}

export async function reorderListRecords(
  table: ListTable,
  changes: { id: string; position: number }[],
): Promise<boolean> {
  return run("write", async (setting, path) => {
    if (path !== null) {
      const stored = await readStandInList(path, table);
      const wanted = new Map(changes.map((change) => [change.id, change.position]));
      const present = new Set<string>();
      for (const element of stored) {
        const record = asStoredListRecord(element);
        if (record !== null && wanted.has(record.id)) present.add(record.id);
      }
      for (const id of wanted.keys()) {
        if (!present.has(id)) return false;
      }
      const next = stored.map((element) => {
        const record = asStoredListRecord(element);
        if (record === null || !wanted.has(record.id)) return element;
        return { ...(element as Record<string, unknown>), position: wanted.get(record.id) };
      });
      await writeStandInList(path, table, next, { stamp: [...wanted.keys()] });
      return true;
    }
    const rows = await clientFor(setting).unsafe(listReorderSql(table), [JSON.stringify(changes)]);
    return rows.length === changes.length;
  });
}

export async function deleteListRecord(table: ListTable, id: string): Promise<boolean> {
  return run("write", async (setting, path) => {
    if (path !== null) {
      const stored = await readStandInList(path, table);
      const kept = stored.filter((element) => asStoredListRecord(element)?.id !== id);
      if (kept.length === stored.length) return false;
      await writeStandInList(path, table, kept, { remove: [id], history: { id, versions: null } });
      return true;
    }
    const rows = await clientFor(setting).unsafe(listDeleteVersionedSql(table), [id]);
    return rows.length > 0;
  });
}

export type StoredPost = { slug: string; published: boolean; data: unknown };

type StandInPost = { slug: string; status: "draft" | "published"; data: unknown };

const POSTS_KEY = "blog_posts";

function asStandInPost(value: unknown): StandInPost | null {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return null;
  const item = value as Record<string, unknown>;
  if (typeof item.slug !== "string") return null;
  if (item.status !== "draft" && item.status !== "published") return null;
  return { slug: item.slug, status: item.status, data: item.data };
}

let standInPostWrites: Promise<unknown> = Promise.resolve();

function serialisePostWrite<T>(work: () => Promise<T>): Promise<T> {
  const next = standInPostWrites.then(work, work);
  standInPostWrites = next.catch(() => undefined);
  return next;
}

function toStoredPost(record: { slug: string; status: string; data: unknown }): StoredPost {
  return { slug: record.slug, published: record.status === "published", data: record.data };
}

function statusOf(record: StoredPost): "draft" | "published" {
  return record.published ? "published" : "draft";
}

export async function readPostRecords(onlyPublished: boolean): Promise<StoredPost[]> {
  return run("read", async (setting, path) => {
    if (path !== null) {
      const records: StoredPost[] = [];
      for (const element of await readStandInList(path, POSTS_KEY)) {
        const post = asStandInPost(element);
        if (post === null) continue;
        const stored = toStoredPost(post);
        if (onlyPublished && !stored.published) continue;
        records.push(stored);
      }
      return records;
    }
    const rows = await clientFor(setting).unsafe(onlyPublished ? POST_READ_PUBLISHED_SQL : POST_READ_ALL_SQL);
    return rows.map((row) => toStoredPost(row as unknown as { slug: string; status: string; data: unknown }));
  });
}

export async function readPostRecord(slug: string, onlyPublished: boolean): Promise<StoredPost | null> {
  return run("read", async (setting, path) => {
    if (path !== null) {
      for (const element of await readStandInList(path, POSTS_KEY)) {
        const post = asStandInPost(element);
        if (post === null || post.slug !== slug) continue;
        const stored = toStoredPost(post);
        if (onlyPublished && !stored.published) return null;
        return stored;
      }
      return null;
    }
    const rows = await clientFor(setting).unsafe(onlyPublished ? POST_READ_ONE_PUBLISHED_SQL : POST_READ_ONE_SQL, [
      slug,
    ]);
    if (rows.length === 0) return null;
    return toStoredPost(rows[0] as unknown as { slug: string; status: string; data: unknown });
  });
}

export async function insertPostRecord(record: StoredPost): Promise<boolean> {
  return run("write", async (setting, path) => {
    if (path !== null) {
      return serialisePostWrite(async () => {
        const stored = await readStandInList(path, POSTS_KEY);
        if (stored.some((element) => asStandInPost(element)?.slug === record.slug)) return false;
        const versions = versionsAfter(
          await readStandInHistory(path, POSTS_KEY, record.slug),
          record.data,
          statusOf(record),
          null,
        );
        await writeStandInList(
          path,
          POSTS_KEY,
          [...stored, { slug: record.slug, status: statusOf(record), data: record.data }],
          { stamp: [record.slug], history: versions === null ? undefined : { id: record.slug, versions } },
        );
        return true;
      });
    }
    const rows = await clientFor(setting).unsafe(POST_INSERT_VERSIONED_SQL, [
      record.slug,
      statusOf(record),
      JSON.stringify(record.data),
    ]);
    return rows.length > 0;
  });
}

export async function updatePostRecord(record: StoredPost): Promise<boolean> {
  return run("write", async (setting, path) => {
    if (path !== null) {
      return serialisePostWrite(async () => {
        const stored = await readStandInList(path, POSTS_KEY);
        let found = false;
        let before: { data: unknown; status: "draft" | "published" } | null = null;
        const next = stored.map((element) => {
          const post = asStandInPost(element);
          if (post === null || post.slug !== record.slug) return element;
          found = true;
          before = { data: post.data, status: post.status };
          return { ...(element as Record<string, unknown>), status: statusOf(record), data: record.data };
        });
        if (!found) return false;
        const versions = versionsAfter(
          await readStandInHistory(path, POSTS_KEY, record.slug),
          record.data,
          statusOf(record),
          before,
        );
        await writeStandInList(path, POSTS_KEY, next, {
          stamp: [record.slug],
          history: versions === null ? undefined : { id: record.slug, versions },
        });
        return true;
      });
    }
    const rows = await clientFor(setting).unsafe(POST_UPDATE_VERSIONED_SQL, [
      record.slug,
      statusOf(record),
      JSON.stringify(record.data),
    ]);
    return rows.length > 0;
  });
}

export async function deletePostRecord(slug: string): Promise<boolean> {
  return run("write", async (setting, path) => {
    if (path !== null) {
      return serialisePostWrite(async () => {
        const stored = await readStandInList(path, POSTS_KEY);
        const kept = stored.filter((element) => asStandInPost(element)?.slug !== slug);
        if (kept.length === stored.length) return false;
        await writeStandInList(path, POSTS_KEY, kept, { remove: [slug], history: { id: slug, versions: null } });
        return true;
      });
    }
    const rows = await clientFor(setting).unsafe(POST_DELETE_VERSIONED_SQL, [slug]);
    return rows.length > 0;
  });
}

export type StoredNote = { id: string; title: string; course: string; body: string };
export type StoredNoteSummary = { id: string; title: string; course: string };

type StandInNote = StoredNote & { savedAt: string };

const NOTES_KEY = "study_notes";
const NOTE_PARTS_KEY = "study_note_parts";

function asStandInPartNoteId(value: unknown): string | null {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return null;
  const noteId = (value as Record<string, unknown>).noteId;
  return typeof noteId === "string" ? noteId : null;
}

function asStandInNote(value: unknown): StandInNote | null {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return null;
  const item = value as Record<string, unknown>;
  if (
    typeof item.id !== "string" ||
    typeof item.title !== "string" ||
    typeof item.course !== "string" ||
    typeof item.body !== "string"
  ) {
    return null;
  }
  return {
    id: item.id,
    title: item.title,
    course: item.course,
    body: item.body,
    savedAt: typeof item.savedAt === "string" ? item.savedAt : "",
  };
}

function noteTime(savedAt: string): number {
  const time = Date.parse(savedAt);
  return Number.isNaN(time) ? 0 : time;
}

// The ISO time to store on a save: the later of now and one millisecond after the highest stored time,
// so two saves in the same millisecond keep their order.
function nextNoteTime(stored: unknown[]): string {
  let top = 0;
  for (const element of stored) {
    const note = asStandInNote(element);
    if (note !== null) top = Math.max(top, noteTime(note.savedAt));
  }
  return new Date(Math.max(Date.now(), top + 1)).toISOString();
}

let standInNoteWrites: Promise<unknown> = Promise.resolve();

function serialiseNoteWrite<T>(work: () => Promise<T>): Promise<T> {
  const next = standInNoteWrites.then(work, work);
  standInNoteWrites = next.catch(() => undefined);
  return next;
}

export async function readNoteSummaries(): Promise<StoredNoteSummary[]> {
  return run("read", async (setting, path) => {
    if (path !== null) {
      const notes: { note: StandInNote; index: number }[] = [];
      (await readStandInList(path, NOTES_KEY)).forEach((element, index) => {
        const note = asStandInNote(element);
        if (note !== null) notes.push({ note, index });
      });
      return notes
        .sort((a, b) => noteTime(b.note.savedAt) - noteTime(a.note.savedAt) || b.index - a.index)
        .map(({ note }) => ({ id: note.id, title: note.title, course: note.course }));
    }
    const rows = await clientFor(setting).unsafe(NOTE_LIST_SQL);
    return rows.map((row) => {
      const item = row as unknown as StoredNoteSummary;
      return { id: item.id, title: item.title, course: item.course };
    });
  });
}

export async function readNoteRecord(id: string): Promise<StoredNote | null> {
  return run("read", async (setting, path) => {
    if (path !== null) {
      for (const element of await readStandInList(path, NOTES_KEY)) {
        const note = asStandInNote(element);
        if (note !== null && note.id === id) {
          return { id: note.id, title: note.title, course: note.course, body: note.body };
        }
      }
      return null;
    }
    const rows = await clientFor(setting).unsafe(NOTE_READ_ONE_SQL, [id]);
    if (rows.length === 0) return null;
    const item = rows[0] as unknown as StoredNote;
    return { id: item.id, title: item.title, course: item.course, body: item.body };
  });
}

export async function insertNoteRecord(record: StoredNote): Promise<void> {
  await run("write", async (setting, path) => {
    if (path !== null) {
      await serialiseNoteWrite(async () => {
        const stored = await readStandInList(path, NOTES_KEY);
        const added = {
          id: record.id,
          title: record.title,
          course: record.course,
          body: record.body,
          savedAt: nextNoteTime(stored),
        };
        const versions = versionsAfter(
          await readStandInHistory(path, NOTES_KEY, record.id),
          { title: record.title, course: record.course, text: record.body },
          undefined,
          null,
        );
        await writeStandInList(
          path,
          NOTES_KEY,
          [...stored, added],
          versions === null ? undefined : { history: { id: record.id, versions } },
        );
      });
      return;
    }
    await clientFor(setting).unsafe(NOTE_INSERT_VERSIONED_SQL, [record.id, record.title, record.course, record.body]);
  });
}

export async function updateNoteRecord(record: StoredNote): Promise<boolean> {
  return run("write", async (setting, path) => {
    if (path !== null) {
      return serialiseNoteWrite(async () => {
        const stored = await readStandInList(path, NOTES_KEY);
        const savedAt = nextNoteTime(stored);
        let found = false;
        let before: { title: string; course: string; text: string } | null = null;
        const next = stored.map((element) => {
          const note = asStandInNote(element);
          if (note === null || note.id !== record.id) return element;
          found = true;
          before = { title: note.title, course: note.course, text: note.body };
          return {
            ...(element as Record<string, unknown>),
            title: record.title,
            course: record.course,
            body: record.body,
            savedAt,
          };
        });
        if (!found) return false;
        const versions = versionsAfter(
          await readStandInHistory(path, NOTES_KEY, record.id),
          { title: record.title, course: record.course, text: record.body },
          undefined,
          { data: before },
        );
        await writeStandInList(
          path,
          NOTES_KEY,
          next,
          versions === null ? undefined : { history: { id: record.id, versions } },
        );
        return true;
      });
    }
    const rows = await clientFor(setting).unsafe(NOTE_UPDATE_VERSIONED_SQL, [
      record.id,
      record.title,
      record.course,
      record.body,
    ]);
    return rows.length > 0;
  });
}

export async function deleteNoteRecord(id: string): Promise<boolean> {
  return run("write", async (setting, path) => {
    if (path !== null) {
      return serialiseNoteWrite(async () => {
        const stored = await readStandInList(path, NOTES_KEY);
        const kept = stored.filter((element) => asStandInNote(element)?.id !== id);
        if (kept.length === stored.length) return false;
        await writeStandInList(path, NOTES_KEY, kept, { history: { id, versions: null } });
        const parts = await readStandInList(path, NOTE_PARTS_KEY);
        const keptParts = parts.filter((element) => asStandInPartNoteId(element) !== id);
        if (keptParts.length !== parts.length) await writeStandInList(path, NOTE_PARTS_KEY, keptParts);
        return true;
      });
    }
    const rows = await clientFor(setting).unsafe(NOTE_DELETE_VERSIONED_SQL, [id]);
    return rows.length > 0;
  });
}

export type NotePartInput = { ordinal: number; headingPath: string; content: string; embedding: number[] };
export type NoteSearchRow = { id: string; searchable: boolean };

// A note is searchable only when stored parts exist for its current title and text with the current model and size.
export async function readNoteSearchStates(model: string, dimensions: number): Promise<NoteSearchRow[]> {
  return runSearch("read", async (setting, path) => {
    if (path !== null) {
      const notes: { note: StandInNote; index: number }[] = [];
      (await readStandInList(path, NOTES_KEY)).forEach((element, index) => {
        const note = asStandInNote(element);
        if (note !== null) notes.push({ note, index });
      });
      const parts = await readStandInList(path, NOTE_PARTS_KEY);
      return notes
        .sort((a, b) => noteTime(b.note.savedAt) - noteTime(a.note.savedAt) || b.index - a.index)
        .map(({ note }) => {
          const hash = noteHashOf(note.title, note.body);
          const searchable = parts.some((element) => {
            if (typeof element !== "object" || element === null || Array.isArray(element)) return false;
            const part = element as Record<string, unknown>;
            return (
              part.noteId === note.id && part.model === model && part.dimensions === dimensions && part.noteHash === hash
            );
          });
          return { id: note.id, searchable };
        });
    }
    const rows = await clientFor(setting).unsafe(NOTE_SEARCH_STATES_SQL, [model, dimensions]);
    return rows.map((row) => {
      const item = row as unknown as { id: string; searchable: unknown };
      return { id: item.id, searchable: item.searchable === true };
    });
  });
}

export type NoteMatch = {
  id: string;
  title: string;
  course: string;
  ordinal: number;
  headingPath: string;
  content: string;
  post?: { status: "Published" | "Draft" };
};

const MATCH_STOP_WORDS = new Set(
  "a an and are as at be by do does for from how in is it of on or the to was what when where which who with".split(" "),
);

function matchWords(text: string): Set<string> {
  return new Set(
    text
      .toLowerCase()
      .split(/[^\p{L}\p{N}]+/u)
      .filter((word) => word !== "" && !MATCH_STOP_WORDS.has(word)),
  );
}

function cosineOf(a: unknown, b: number[]): number {
  if (!Array.isArray(a) || a.length === 0 || b.length === 0) return 0;
  const size = Math.min(a.length, b.length);
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let index = 0; index < size; index += 1) {
    const x = typeof a[index] === "number" ? (a[index] as number) : 0;
    const y = b[index];
    dot += x * y;
    normA += x * x;
    normB += y * y;
  }
  return normA === 0 || normB === 0 ? 0 : dot / (Math.sqrt(normA) * Math.sqrt(normB));
}

// The pieces of current, searchable notes that match a question by words or by meaning, best first.
export async function readNoteMatches(input: {
  vector: number[];
  question: string;
  model: string;
  dimensions: number;
  threshold: number;
  limit: number;
  noteIds?: string[] | null;
  includePosts?: boolean;
}): Promise<NoteMatch[]> {
  const wanted = input.noteIds === undefined || input.noteIds === null ? null : new Set(input.noteIds);
  return runSearch("read", async (setting, path) => {
    if (path !== null) {
      const notes = new Map<string, StandInNote>();
      for (const element of await readStandInList(path, NOTES_KEY)) {
        const note = asStandInNote(element);
        if (note !== null) notes.set(note.id, note);
      }
      const questionWords = matchWords(input.question);
      const found: { match: NoteMatch; words: number; similarity: number; isPost: boolean }[] = [];
      for (const element of await readStandInList(path, NOTE_PARTS_KEY)) {
        if (typeof element !== "object" || element === null || Array.isArray(element)) continue;
        const part = element as Record<string, unknown>;
        if (typeof part.noteId !== "string") continue;
        if (wanted !== null && !wanted.has(part.noteId)) continue;
        const note = notes.get(part.noteId);
        if (note === undefined) continue;
        if (
          part.model !== input.model ||
          part.dimensions !== input.dimensions ||
          part.noteHash !== noteHashOf(note.title, note.body) ||
          typeof part.ordinal !== "number" ||
          typeof part.headingPath !== "string" ||
          typeof part.content !== "string"
        ) {
          continue;
        }
        const held = matchWords(part.headingPath + " " + part.content);
        let words = 0;
        for (const word of questionWords) if (held.has(word)) words += 1;
        const similarity = cosineOf(part.embedding, input.vector);
        if (words === 0 && similarity < input.threshold) continue;
        found.push({
          match: {
            id: note.id,
            title: note.title,
            course: note.course,
            ordinal: part.ordinal,
            headingPath: part.headingPath,
            content: part.content,
          },
          words,
          similarity,
          isPost: false,
        });
      }
      if (input.includePosts === true) {
        const posts = new Map<string, { status: "Published" | "Draft"; title: string; body: string }>();
        for (const element of await readStandInList(path, POSTS_KEY)) {
          const post = asStandInPost(element);
          if (post === null) continue;
          const data =
            typeof post.data === "object" && post.data !== null && !Array.isArray(post.data)
              ? (post.data as Record<string, unknown>)
              : {};
          posts.set(post.slug, {
            status: post.status === "published" ? "Published" : "Draft",
            title: typeof data.title === "string" ? data.title : "",
            body: typeof data.body === "string" ? data.body : "",
          });
        }
        for (const element of await readStandInList(path, POST_PARTS_KEY)) {
          if (typeof element !== "object" || element === null || Array.isArray(element)) continue;
          const part = element as Record<string, unknown>;
          if (typeof part.postSlug !== "string") continue;
          const post = posts.get(part.postSlug);
          if (post === undefined) continue;
          if (
            part.model !== input.model ||
            part.dimensions !== input.dimensions ||
            part.postHash !== noteHashOf(post.title, post.body) ||
            typeof part.ordinal !== "number" ||
            typeof part.headingPath !== "string" ||
            typeof part.content !== "string"
          ) {
            continue;
          }
          const held = matchWords(part.headingPath + " " + part.content);
          let words = 0;
          for (const word of questionWords) if (held.has(word)) words += 1;
          const similarity = cosineOf(part.embedding, input.vector);
          if (words === 0 && similarity < input.threshold) continue;
          found.push({
            match: {
              id: part.postSlug,
              title: post.title,
              course: "",
              ordinal: part.ordinal,
              headingPath: part.headingPath,
              content: part.content,
              post: { status: post.status },
            },
            words,
            similarity,
            isPost: true,
          });
        }
      }
      found.sort(
        (a, b) =>
          b.words - a.words ||
          b.similarity - a.similarity ||
          Number(a.isPost) - Number(b.isPost) ||
          (a.match.id < b.match.id ? -1 : a.match.id > b.match.id ? 1 : 0) ||
          a.match.ordinal - b.match.ordinal,
      );
      return found.slice(0, input.limit).map((entry) => entry.match);
    }
    const rows = await clientFor(setting).unsafe(NOTE_MATCHES_SQL, [
      "[" + input.vector.join(",") + "]",
      input.question,
      input.model,
      input.dimensions,
      input.threshold,
      input.limit,
      input.noteIds === undefined || input.noteIds === null ? null : JSON.stringify(input.noteIds),
      input.includePosts === true,
    ]);
    return rows.map((row) => {
      const item = row as unknown as {
        kind: string;
        id: string;
        title: string;
        course: string;
        status: string;
        ordinal: number | string;
        heading_path: string;
        content: string;
      };
      const match: NoteMatch = {
        id: item.id,
        title: item.title,
        course: item.course,
        ordinal: Number(item.ordinal),
        headingPath: item.heading_path,
        content: item.content,
      };
      if (item.kind === "p") {
        match.course = "";
        match.post = { status: item.status === "published" ? "Published" : "Draft" };
      }
      return match;
    });
  });
}

// Replaces a note's parts, only while the note still has the title and text the parts were made from.
export async function writeNoteParts(input: {
  id: string;
  title: string;
  body: string;
  hash: string;
  model: string;
  dimensions: number;
  parts: NotePartInput[];
}): Promise<"written" | "gone"> {
  return runSearch("write", async (setting, path) => {
    if (path !== null) {
      return serialiseNoteWrite(async () => {
        const notes = await readStandInList(path, NOTES_KEY);
        const current = notes.some((element) => {
          const note = asStandInNote(element);
          return note !== null && note.id === input.id && note.title === input.title && note.body === input.body;
        });
        if (!current) return "gone" as const;
        const stored = await readStandInList(path, NOTE_PARTS_KEY);
        const createdAt = new Date().toISOString();
        const next = [
          ...stored.filter((element) => asStandInPartNoteId(element) !== input.id),
          ...input.parts.map((part) => ({
            noteId: input.id,
            ordinal: part.ordinal,
            headingPath: part.headingPath,
            content: part.content,
            noteHash: input.hash,
            model: input.model,
            dimensions: input.dimensions,
            embedding: part.embedding,
            createdAt,
          })),
        ];
        await writeStandInList(path, NOTE_PARTS_KEY, next);
        return "written" as const;
      });
    }
    return clientFor(setting).begin(async (tx) => {
      const found = await tx.unsafe(NOTE_PARTS_GUARD_SQL, [input.id, input.title, input.body]);
      if (found.length === 0) return "gone" as const;
      await tx.unsafe(NOTE_PARTS_DELETE_SQL, [input.id]);
      await tx.unsafe(NOTE_PARTS_INSERT_SQL, [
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
      return "written" as const;
    });
  });
}

const POST_PARTS_KEY = "post_search_parts";

function postTextOf(data: unknown): { title: string; body: string } {
  const record = typeof data === "object" && data !== null && !Array.isArray(data) ? (data as Record<string, unknown>) : {};
  return {
    title: typeof record.title === "string" ? record.title : "",
    body: typeof record.body === "string" ? record.body : "",
  };
}

// One element per post, ascending slug; a post is searchable when stored pieces exist for its current title and text.
export async function readPostSearchStates(
  model: string,
  dimensions: number,
): Promise<{ slug: string; searchable: boolean }[]> {
  return runSearch("read", async (setting, path) => {
    if (path !== null) {
      const posts: { slug: string; hash: string }[] = [];
      for (const element of await readStandInList(path, POSTS_KEY)) {
        const post = asStandInPost(element);
        if (post === null) continue;
        const text = postTextOf(post.data);
        posts.push({ slug: post.slug, hash: noteHashOf(text.title, text.body) });
      }
      const parts = await readStandInList(path, POST_PARTS_KEY);
      return posts
        .sort((a, b) => (a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0))
        .map(({ slug, hash }) => ({
          slug,
          searchable: parts.some((element) => {
            if (typeof element !== "object" || element === null || Array.isArray(element)) return false;
            const part = element as Record<string, unknown>;
            return part.postSlug === slug && part.model === model && part.dimensions === dimensions && part.postHash === hash;
          }),
        }));
    }
    const rows = await clientFor(setting).unsafe(POST_SEARCH_STATES_SQL, [model, dimensions]);
    return rows.map((row) => {
      const item = row as unknown as { slug: string; searchable: unknown };
      return { slug: item.slug, searchable: item.searchable === true };
    });
  });
}

function asStandInPartSlug(value: unknown): string | null {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return null;
  const slug = (value as Record<string, unknown>).postSlug;
  return typeof slug === "string" ? slug : null;
}

// Removes the stored pieces of posts that no longer exist.
export async function deleteOrphanPostParts(): Promise<void> {
  await runSearch("write", async (setting, path) => {
    if (path !== null) {
      await serialisePostWrite(async () => {
        const slugs = new Set<string>();
        for (const element of await readStandInList(path, POSTS_KEY)) {
          const post = asStandInPost(element);
          if (post !== null) slugs.add(post.slug);
        }
        const stored = await readStandInList(path, POST_PARTS_KEY);
        const kept = stored.filter((element) => {
          const slug = asStandInPartSlug(element);
          return slug !== null && slugs.has(slug);
        });
        if (kept.length !== stored.length) await writeStandInList(path, POST_PARTS_KEY, kept);
      });
      return;
    }
    await clientFor(setting).unsafe(POST_PARTS_ORPHANS_SQL);
  });
}

// Replaces a post's pieces. No lock and no guard on the post: pieces of text that no longer matches are hidden by the fingerprint.
export async function writePostParts(input: {
  slug: string;
  hash: string;
  model: string;
  dimensions: number;
  parts: NotePartInput[];
}): Promise<void> {
  await runSearch("write", async (setting, path) => {
    if (path !== null) {
      await serialisePostWrite(async () => {
        const stored = await readStandInList(path, POST_PARTS_KEY);
        const createdAt = new Date().toISOString();
        const next = [
          ...stored.filter((element) => asStandInPartSlug(element) !== input.slug),
          ...input.parts.map((part) => ({
            postSlug: input.slug,
            ordinal: part.ordinal,
            headingPath: part.headingPath,
            content: part.content,
            postHash: input.hash,
            model: input.model,
            dimensions: input.dimensions,
            embedding: part.embedding,
            createdAt,
          })),
        ];
        await writeStandInList(path, POST_PARTS_KEY, next);
      });
      return;
    }
    await clientFor(setting).begin(async (tx) => {
      await tx.unsafe(POST_PARTS_DELETE_SQL, [input.slug]);
      await tx.unsafe(POST_PARTS_INSERT_SQL, [
        input.slug,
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

function parsedTime(value: unknown): number | null {
  if (typeof value !== "string") return null;
  const time = new Date(value).getTime();
  return Number.isNaN(time) ? null : time;
}

async function standInStamp(path: string, table: string, id: string | null): Promise<unknown> {
  const map = await readStandInValue(path, "updatedAt");
  if (typeof map !== "object" || map === null || Array.isArray(map)) return undefined;
  const entry = (map as Record<string, unknown>)[table];
  if (id === null) return entry;
  if (typeof entry !== "object" || entry === null || Array.isArray(entry)) return undefined;
  return (entry as Record<string, unknown>)[id];
}

async function standInStamps(path: string, table: string): Promise<Record<string, unknown>> {
  const entry = await standInStamp(path, table, null);
  return typeof entry === "object" && entry !== null && !Array.isArray(entry) ? (entry as Record<string, unknown>) : {};
}

async function standInPublishTime(path: string): Promise<number | null> {
  const state = await readStandInValue(path, "publishState");
  if (typeof state !== "object" || state === null || Array.isArray(state)) return null;
  return parsedTime((state as Record<string, unknown>).lastPublishedAt);
}

// Stand-in rule: changed when no Publish is recorded, or when the stamp parses and is later.
function standInChanged(stamp: unknown, published: number | null): boolean {
  if (published === null) return true;
  const edited = parsedTime(stamp);
  return edited !== null && edited > published;
}

export async function readPublishTime(): Promise<string | null> {
  return run("read", async (setting, path) => {
    if (path !== null) {
      const time = await standInPublishTime(path);
      return time === null ? null : new Date(time).toISOString();
    }
    const rows = await clientFor(setting).unsafe(READ_PUBLISH_TIME_SQL, [PUBLISH_STATE_ID]);
    if (rows.length === 0) return null;
    const value = (rows[0] as unknown as { last_published_at: unknown }).last_published_at;
    const time = new Date(value as string | number | Date);
    return Number.isNaN(time.getTime()) ? null : time.toISOString();
  });
}

export async function writePublishTime(): Promise<void> {
  await run("write", async (setting, path) => {
    if (path !== null) {
      await writeStandInValue(path, "publishState", { lastPublishedAt: new Date().toISOString() });
      return;
    }
    await clientFor(setting).unsafe(WRITE_PUBLISH_TIME_SQL, [PUBLISH_STATE_ID]);
  });
}

export async function readChangedListRecords(table: ListTable): Promise<StoredListRecord[]> {
  return run("read", async (setting, path) => {
    if (path !== null) {
      const published = await standInPublishTime(path);
      const stamps = await standInStamps(path, table);
      const changed: { record: StoredListRecord; index: number }[] = [];
      (await readStandInList(path, table)).forEach((element, index) => {
        const record = asStoredListRecord(element);
        if (record === null) return;
        if (!standInChanged(stamps[record.id], published)) return;
        changed.push({ record, index });
      });
      return changed
        .sort((a, b) => a.record.position - b.record.position || a.index - b.index)
        .map((item) => item.record);
    }
    const rows = await clientFor(setting).unsafe(listChangedSql(table));
    return rows.map((row) => {
      const item = row as unknown as { id: string; position: number | string; data: unknown };
      return { id: item.id, position: Number(item.position), data: item.data };
    });
  });
}

export async function readChangedPostRecords(): Promise<StoredPost[]> {
  return run("read", async (setting, path) => {
    if (path !== null) {
      const published = await standInPublishTime(path);
      const stamps = await standInStamps(path, POSTS_KEY);
      const records: StoredPost[] = [];
      for (const element of await readStandInList(path, POSTS_KEY)) {
        const post = asStandInPost(element);
        if (post === null) continue;
        if (!standInChanged(stamps[post.slug], published)) continue;
        records.push(toStoredPost(post));
      }
      return records.sort((a, b) => (a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0));
    }
    const rows = await clientFor(setting).unsafe(POST_CHANGED_SQL);
    return rows.map((row) => toStoredPost(row as unknown as { slug: string; status: string; data: unknown }));
  });
}

export async function readProfileChanged(): Promise<boolean> {
  return run("read", async (setting, path) => {
    if (path !== null) {
      if ((await readStandIn(path)) === null) return false;
      const published = await standInPublishTime(path);
      return standInChanged(await standInStamp(path, "profile", null), published);
    }
    const rows = await clientFor(setting).unsafe(PROFILE_CHANGED_SQL, [PROFILE_DOC_ID]);
    return rows.length > 0;
  });
}
