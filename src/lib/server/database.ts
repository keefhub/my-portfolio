import "server-only";
import postgres from "postgres";
import { PROFILE_DOC_ID, type ProfileContent } from "@/lib/admin/profile";
import { databaseLogLine, type DatabaseOperation } from "@/lib/admin/dblog";
import { READ_PROFILE_SQL, SCHEMA_STATEMENTS } from "@/lib/server/sql";
import { CHAT_SCHEMA_STATEMENTS } from "@/lib/server/chatSql";
import { TASK_SCHEMA_STATEMENTS } from "@/lib/server/taskSql";
import { TASK_TAG_SCHEMA_STATEMENTS } from "@/lib/server/taskTagSql";
import { TASK_CHECKLIST_SCHEMA_STATEMENTS } from "@/lib/server/taskChecklistSql";
import { TASK_NOTE_SCHEMA_STATEMENTS } from "@/lib/server/taskNoteSql";
import { TASK_SEARCH_SCHEMA_STATEMENTS } from "@/lib/server/taskSearchSql";
import { TASK_TIME_SCHEMA_STATEMENTS } from "@/lib/server/taskTimeSql";
import { REMINDER_RUN_SCHEMA_STATEMENTS, REMINDER_SCHEMA_STATEMENTS } from "@/lib/server/reminderSql";
import {
  DELETE_IMAGE_SQL,
  IMAGE_EXISTS_SQL,
  IMAGE_SCHEMA_STATEMENTS,
  INSERT_IMAGE_SQL,
  LIST_IMAGES_SQL,
} from "@/lib/server/imageSql";
import { LIST_TABLES, listReadSql, listReorderSql, listSchemaStatements, type ListTable } from "@/lib/server/listSql";
import {
  HISTORY_SCHEMA_STATEMENTS,
  listDeleteVersionedSql,
  listInsertVersionedSql,
  listUpdateVersionedSql,
  POST_DELETE_VERSIONED_SQL,
  POST_INSERT_VERSIONED_SQL,
  POST_UPDATE_VERSIONED_SQL,
  PROFILE_HISTORY_ITEM,
  PROFILE_WRITE_VERSIONED_SQL,
  READ_VERSIONS_SQL,
  type HistoryKind,
} from "@/lib/server/historySql";
import { NOTE_SCHEMA_STATEMENTS } from "@/lib/server/noteSql";
import {
  NOTE_SEARCH_SCHEMA_STATEMENTS,
  POST_PARTS_DELETE_SQL,
  POST_PARTS_INSERT_SQL,
  POST_PARTS_ORPHANS_SQL,
  POST_SEARCH_SCHEMA_STATEMENTS,
  POST_SEARCH_STATES_SQL,
} from "@/lib/server/noteSearchSql";
import { noteHashOf, postTextOf } from "@/lib/server/noteParts";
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
import { asStandInVersion, versionsAfter } from "@/lib/server/standInVersions";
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

// The Vercel Supabase integration's POSTGRES_URL ends in options such as
// "?sslmode=require&supa=base-pooler.x"; the driver would send unknown ones to
// the server as startup parameters. TLS is forced below, so the query is dropped.
function withoutQuery(setting: string): string {
  const query = setting.indexOf("?", setting.lastIndexOf("@") + 1);
  return query === -1 ? setting : setting.slice(0, query);
}

export function clientFor(setting: string): Client {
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

// One first-use step per name, run once for a setting. A failed attempt is forgotten, so the next call tries again.
const onceSteps = new Map<string, { setting: string; ready: Promise<void> }>();

function ensureOnce(step: string, setting: string, create: () => Promise<void>): Promise<void> {
  const held = onceSteps.get(step);
  if (held !== undefined && held.setting === setting) return held.ready;
  const attempt = create();
  onceSteps.set(step, { setting, ready: attempt });
  attempt.catch(() => {
    if (onceSteps.get(step)?.ready === attempt) onceSteps.delete(step);
  });
  return attempt;
}

async function runSchemaStatements(sql: Client, statements: readonly string[]): Promise<void> {
  for (const statement of statements) {
    await runSchemaStatement(sql, statement);
  }
}

async function ensureSchema(setting: string, sql: Client): Promise<void> {
  return ensureOnce("schema", setting, async () => {
    await runSchemaStatements(sql, SCHEMA_STATEMENTS);
    await runSchemaStatements(sql, IMAGE_SCHEMA_STATEMENTS);
    for (const table of LIST_TABLES) {
      await runSchemaStatements(sql, listSchemaStatements(table));
    }
    await runSchemaStatements(sql, POST_SCHEMA_STATEMENTS);
    await runSchemaStatements(sql, PUBLISH_SCHEMA_STATEMENTS);
    await runSchemaStatements(sql, HISTORY_SCHEMA_STATEMENTS);
    await runSchemaStatements(sql, NOTE_SCHEMA_STATEMENTS);
  });
}

type Work<T> = (setting: string, path: string | null) => Promise<T>;


export async function run<T>(operation: "read" | "write", work: Work<T>): Promise<T> {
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

// A table family with its own first-use step, run only by the functions that use it, so a failure there cannot
// reach any other database call. In the test run a marker in the stand-in file makes the family unreachable.
function ownSchemaRunner(own: { step: string; statements: readonly string[]; marker: string; message: string; code: string }) {
  return <T>(operation: "read" | "write", work: Work<T>): Promise<T> =>
    run(operation, async (setting, path) => {
      if (path !== null) {
        if ((await readStandInValue(path, own.marker)) === true) {
          throw Object.assign(new Error(own.message), { code: own.code });
        }
        return work(setting, path);
      }
      await ensureOnce(own.step, setting, () => runSchemaStatements(clientFor(setting), own.statements));
      return work(setting, null);
    });
}

// The vector extension and the parts tables: run only by the search record functions.
export const runSearch = ownSchemaRunner({
  step: "search",
  statements: [...NOTE_SEARCH_SCHEMA_STATEMENTS, ...POST_SEARCH_SCHEMA_STATEMENTS],
  marker: "searchUnreachable",
  message: "The search storage is unavailable.",
  code: "SEARCH",
});

// The pieces of task text kept for questions, with the task tables they are read from: run only by the task text functions.
export const runTaskSearch = ownSchemaRunner({ step: "taskSearch", statements: [...TASK_SCHEMA_STATEMENTS, ...TASK_CHECKLIST_SCHEMA_STATEMENTS, ...TASK_NOTE_SCHEMA_STATEMENTS, ...TASK_SEARCH_SCHEMA_STATEMENTS], marker: "taskSearchUnreachable", message: "The task search storage is unavailable.", code: "TASK_SEARCH" });

// The usage counts table: run only by the two usage functions below.
const runUsage = ownSchemaRunner({
  step: "usage",
  statements: USAGE_SCHEMA_STATEMENTS,
  marker: "usageUnreachable",
  message: "The usage storage is unavailable.",
  code: "USAGE",
});

// The saved Ask chats tables: run only by the chat service.
export const runChats = ownSchemaRunner({
  step: "chats",
  statements: CHAT_SCHEMA_STATEMENTS,
  marker: "chatsUnreachable",
  message: "The chat storage is unavailable.",
  code: "CHATS",
});

// The task board tables: run only by the task column service.
export const runTasks = ownSchemaRunner({
  step: "tasks",
  statements: TASK_SCHEMA_STATEMENTS,
  marker: "tasksUnreachable",
  message: "The task storage is unavailable.",
  code: "TASKS",
});

// The task tag tables (they reference tasks, so the task tables come first): run only by the tag service.
export const runTags = ownSchemaRunner({
  step: "tags",
  statements: [...TASK_SCHEMA_STATEMENTS, ...TASK_TAG_SCHEMA_STATEMENTS],
  marker: "tagsUnreachable",
  message: "The tag storage is unavailable.",
  code: "TAGS",
});

// The checklist item table (it references tasks, so the task tables come first): run only by the checklist service.
export const runChecklist = ownSchemaRunner({
  step: "checklist",
  statements: [...TASK_SCHEMA_STATEMENTS, ...TASK_CHECKLIST_SCHEMA_STATEMENTS],
  marker: "checklistUnreachable",
  message: "The checklist storage is unavailable.",
  code: "CHECKLIST",
});

// The dated notes table (it references tasks, so the task tables come first): run only by the notes service.
export const runTaskNotes = ownSchemaRunner({
  step: "taskNotes",
  statements: [...TASK_SCHEMA_STATEMENTS, ...TASK_NOTE_SCHEMA_STATEMENTS],
  marker: "taskNotesUnreachable",
  message: "The notes storage is unavailable.",
  code: "TASK_NOTES",
});

// The time entries and timers tables (they reference tasks, so the task tables come first): run only by the time service.
export const runTaskTime = ownSchemaRunner({
  step: "taskTime",
  statements: [...TASK_SCHEMA_STATEMENTS, ...TASK_TIME_SCHEMA_STATEMENTS],
  marker: "taskTimeUnreachable",
  message: "The time storage is unavailable.",
  code: "TASK_TIME",
});

// The push subscription table (it references nothing): run only by the reminder service.
export const runReminders = ownSchemaRunner({ step: "reminders", statements: REMINDER_SCHEMA_STATEMENTS, marker: "remindersUnreachable", message: "The reminder storage is unavailable.", code: "REMINDERS" });

// The sent-day record and the subscriptions it follows: run only by the daily reminder.
export const runDailyReminder = ownSchemaRunner({ step: "dailyReminder", statements: REMINDER_RUN_SCHEMA_STATEMENTS, marker: "dailyReminderUnreachable", message: "The reminder record is unavailable.", code: "DAILY_REMINDER" });

// One queue of stand-in writes: each write waits for the one before it, and a failed write does not stop the next.
export function standInWriteQueue(): <T>(work: () => Promise<T>) => Promise<T> {
  let tail: Promise<unknown> = Promise.resolve();
  return <T>(work: () => Promise<T>): Promise<T> => {
    const next = tail.then(work, work);
    tail = next.catch(() => undefined);
    return next;
  };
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

const serialiseUsageWrite = standInWriteQueue();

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

export const POSTS_KEY = "blog_posts";

export function asStandInPost(value: unknown): StandInPost | null {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return null;
  const item = value as Record<string, unknown>;
  if (typeof item.slug !== "string") return null;
  if (item.status !== "draft" && item.status !== "published") return null;
  return { slug: item.slug, status: item.status, data: item.data };
}

const serialisePostWrite = standInWriteQueue();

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

export type NotePartInput = { ordinal: number; headingPath: string; content: string; embedding: number[] };

// The input of the hybrid statement that reads the pieces of notes (and, when asked, posts) matching a question.
export type NoteMatchQuery = {
  vector: number[];
  question: string;
  model: string;
  dimensions: number;
  threshold: number;
  limit: number;
  noteIds?: string[] | null;
  includePosts?: boolean;
  includeTasks?: boolean;
};

export const POST_PARTS_KEY = "post_search_parts";
export const TASK_PARTS_KEY = "task_search_parts";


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
