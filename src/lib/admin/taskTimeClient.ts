import type { TaskTimer, TimeEntry, TimeProblem } from "@/lib/admin/taskTime";
import { hasOnlyKeys, isObject, requestFailure } from "@/lib/admin/wire";

export class TaskTimeRejected extends Error {
  readonly problem: TimeProblem;
  constructor(problem: TimeProblem) {
    super(problem);
    this.name = "TaskTimeRejected";
    this.problem = problem;
  }
}

export type TaskTimeStore = {
  list(): Promise<{ entries: TimeEntry[]; timers: TaskTimer[]; now: string }>;
  start(taskId: string): Promise<{ timer: TaskTimer; now: string }>;
  stop(taskId: string): Promise<TimeEntry>;
  add(taskId: string, minutes: number, date: string): Promise<TimeEntry>;
  remove(id: string): Promise<void>;
};

const DEFAULT_URL = "/api/admin/tasks/time/";
const TIMEOUT_MS = 10000;
const DAY_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const INSTANT_PATTERN = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;

async function send(url: string, method: string, body?: unknown): Promise<Response> {
  const init: RequestInit = { method, cache: "no-store", signal: AbortSignal.timeout(TIMEOUT_MS) };
  if (body !== undefined) {
    init.headers = { "content-type": "application/json" };
    init.body = JSON.stringify(body);
  }
  try {
    return await fetch(url, init);
  } catch {
    throw requestFailure();
  }
}

async function readJson(response: Response): Promise<unknown> {
  try {
    return (await response.json()) as unknown;
  } catch {
    throw requestFailure();
  }
}

function readEntry(value: unknown): TimeEntry {
  if (!isObject(value) || !hasOnlyKeys(value, ["id", "taskId", "minutes", "date"])) throw requestFailure();
  const { id, taskId, minutes, date } = value;
  if (
    typeof id !== "string" ||
    typeof taskId !== "string" ||
    typeof minutes !== "number" ||
    !Number.isInteger(minutes) ||
    minutes < 0 ||
    typeof date !== "string" ||
    !DAY_PATTERN.test(date)
  ) {
    throw requestFailure();
  }
  return { id, taskId, minutes, date };
}

function readTimer(value: unknown): TaskTimer {
  if (!isObject(value) || !hasOnlyKeys(value, ["taskId", "startedAt"])) throw requestFailure();
  const { taskId, startedAt } = value;
  if (typeof taskId !== "string" || typeof startedAt !== "string" || !INSTANT_PATTERN.test(startedAt)) {
    throw requestFailure();
  }
  return { taskId, startedAt };
}

function readNow(value: unknown): string {
  if (typeof value !== "string" || !INSTANT_PATTERN.test(value)) throw requestFailure();
  return value;
}

const BAD_REQUESTS: readonly string[] = [
  "minutes-required",
  "minutes-not-whole",
  "minutes-too-small",
  "minutes-too-large",
  "date-required",
  "date-invalid",
  "date-in-future",
];

async function readRejection(response: Response): Promise<void> {
  if (response.status !== 400 && response.status !== 409) return;
  let body: unknown;
  try {
    body = (await response.clone().json()) as unknown;
  } catch {
    return;
  }
  if (!isObject(body) || !hasOnlyKeys(body, ["error"])) return;
  const error = body.error;
  if (response.status === 409 && (error === "too-many" || error === "timer-running")) {
    throw new TaskTimeRejected(error);
  }
  if (response.status === 400 && typeof error === "string" && BAD_REQUESTS.includes(error)) {
    throw new TaskTimeRejected(error as TimeProblem);
  }
}

async function readEntryReply(response: Response): Promise<TimeEntry> {
  await readRejection(response);
  if (response.status !== 200) throw requestFailure();
  const body = await readJson(response);
  if (!isObject(body) || !hasOnlyKeys(body, ["entry"])) throw requestFailure();
  return readEntry(body.entry);
}

export function createHttpTaskTimeStore(url: string = DEFAULT_URL): TaskTimeStore {
  const taskUrl = (taskId: string): string => url + "?taskId=" + encodeURIComponent(taskId);
  return {
    async list() {
      const response = await send(url, "GET");
      if (response.status !== 200) throw requestFailure();
      const body = await readJson(response);
      if (
        !isObject(body) ||
        !hasOnlyKeys(body, ["entries", "timers", "now"]) ||
        !Array.isArray(body.entries) ||
        !Array.isArray(body.timers)
      ) {
        throw requestFailure();
      }
      return {
        entries: (body.entries as unknown[]).map(readEntry),
        timers: (body.timers as unknown[]).map(readTimer),
        now: readNow(body.now),
      };
    },
    async start(taskId) {
      const response = await send(taskUrl(taskId), "PUT");
      await readRejection(response);
      if (response.status !== 200) throw requestFailure();
      const body = await readJson(response);
      if (!isObject(body) || !hasOnlyKeys(body, ["timer", "now"])) throw requestFailure();
      return { timer: readTimer(body.timer), now: readNow(body.now) };
    },
    async stop(taskId) {
      return readEntryReply(await send(taskUrl(taskId), "DELETE"));
    },
    async add(taskId, minutes, date) {
      return readEntryReply(await send(url, "POST", { taskId, minutes, date }));
    },
    async remove(id) {
      const response = await send(url + "?id=" + encodeURIComponent(id), "DELETE");
      if (response.status !== 200) throw requestFailure();
      const body = await readJson(response);
      if (!isObject(body) || !hasOnlyKeys(body, ["deleted"]) || body.deleted !== true) throw requestFailure();
    },
  };
}
