import { isDayText } from "@/lib/admin/calendar";
import {
  DAY_PROBLEMS,
  MINUTES_PROBLEMS,
  type TaskTimer,
  type TimeEntry,
  type TimeProblem,
} from "@/lib/admin/taskTime";
import { readEnvelope, readList, rejectIfRefused, Rejected, request, type Reply } from "@/lib/admin/restClient";
import { hasOnlyKeys, isObject, requestFailure } from "@/lib/admin/wire";

export class TaskTimeRejected extends Rejected<TimeProblem> {
  constructor(problem: TimeProblem) {
    super(problem, "TaskTimeRejected");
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
const INSTANT_PATTERN = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;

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
    !isDayText(date)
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

const REFUSALS = {
  400: [...MINUTES_PROBLEMS, ...DAY_PROBLEMS],
  409: ["too-many", "timer-running"],
} as const satisfies Record<number, readonly TimeProblem[]>;

function refuse(reply: Reply): void {
  rejectIfRefused<TimeProblem>(reply, REFUSALS, (p) => new TaskTimeRejected(p));
}

function readEntryReply(reply: Reply): TimeEntry {
  refuse(reply);
  if (reply.status !== 200) throw requestFailure();
  return readEnvelope(reply.body, "entry", readEntry);
}

export function createHttpTaskTimeStore(url: string = DEFAULT_URL): TaskTimeStore {
  const taskUrl = (taskId: string): string => url + "?taskId=" + encodeURIComponent(taskId);
  return {
    async list() {
      const { status, body } = await request(url, "GET");
      if (status !== 200) throw requestFailure();
      if (!isObject(body) || !hasOnlyKeys(body, ["entries", "timers", "now"])) throw requestFailure();
      return {
        entries: readList(body.entries, readEntry),
        timers: readList(body.timers, readTimer),
        now: readNow(body.now),
      };
    },
    async start(taskId) {
      const reply = await request(taskUrl(taskId), "PUT");
      refuse(reply);
      if (reply.status !== 200) throw requestFailure();
      if (!isObject(reply.body) || !hasOnlyKeys(reply.body, ["timer", "now"])) throw requestFailure();
      return { timer: readTimer(reply.body.timer), now: readNow(reply.body.now) };
    },
    async stop(taskId) {
      return readEntryReply(await request(taskUrl(taskId), "DELETE"));
    },
    async add(taskId, minutes, date) {
      return readEntryReply(await request(url, "POST", { taskId, minutes, date }));
    },
    async remove(id) {
      const { status, body } = await request(url + "?id=" + encodeURIComponent(id), "DELETE");
      if (status !== 200) throw requestFailure();
      if (!isObject(body) || !hasOnlyKeys(body, ["deleted"]) || body.deleted !== true) throw requestFailure();
    },
  };
}
