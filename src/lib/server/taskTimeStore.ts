import "server-only";
import { randomUUID } from "node:crypto";
import { LIST_ID_PATTERN } from "@/lib/admin/list";
import { singaporeDay } from "@/lib/admin/singaporeDay";
import {
  ENTRY_LIMIT,
  checkEntryDay,
  checkMinutes,
  type DayProblem,
  type MinutesProblem,
  type TaskTimer,
  type TimeEntry,
} from "@/lib/admin/taskTime";
import { hasOnlyKeys, isObject } from "@/lib/admin/wire";
import { clientFor, standInWriteQueue } from "@/lib/server/database";
import { countedRows } from "@/lib/server/taskChildService";
import { runTaskTime } from "@/lib/server/taskRunners";
import { readStandInList, readStandInValue, writeStandInList } from "@/lib/server/standin";
import {
  TIME_COUNT_SQL,
  TIME_ENTRIES_LIST_SQL,
  TIME_ENTRY_DELETE_SQL,
  TIME_ENTRY_INSERT_SQL,
  TIME_TASK_LOCK_SQL,
  TIME_TIMERS_LIST_SQL,
  TIMER_DELETE_SQL,
  TIMER_READ_SQL,
  TIMER_START_SQL,
} from "@/lib/server/taskTimeSql";

// The owner's time entries and running timers. Talks only to the database.

export type TaskTimeService = {
  list(): Promise<{ entries: TimeEntry[]; timers: TaskTimer[]; now: string }>;
  add(
    body: unknown,
  ): Promise<{ entry: TimeEntry } | { problem: MinutesProblem | DayProblem | "too-many" | "invalid" | "not-found" }>;
  start(
    taskId: unknown,
  ): Promise<{ timer: TaskTimer; now: string } | { problem: "invalid" | "not-found" | "timer-running" }>;
  stop(taskId: unknown): Promise<{ entry: TimeEntry } | { problem: "invalid" | "not-found" | "too-many" }>;
  removeEntry(id: unknown): Promise<"deleted" | "invalid" | "not-found">;
};

const ENTRIES_KEY = "task_time_entries";
const TIMERS_KEY = "task_timers";
const TASKS_KEY = "tasks";

function standInEntries(stored: unknown[]): TimeEntry[] {
  const entries: TimeEntry[] = [];
  for (const element of stored) {
    if (!isObject(element)) continue;
    const { id, taskId, minutes, date } = element;
    if (
      typeof id === "string" &&
      typeof taskId === "string" &&
      typeof minutes === "number" &&
      typeof date === "string"
    ) {
      entries.push({ id, taskId, minutes, date });
    }
  }
  return entries;
}

function standInTimers(stored: unknown[]): TaskTimer[] {
  const timers: TaskTimer[] = [];
  for (const element of stored) {
    if (!isObject(element)) continue;
    const { taskId, startedAt } = element;
    if (typeof taskId === "string" && typeof startedAt === "string") timers.push({ taskId, startedAt });
  }
  return timers;
}

function checkedId(id: unknown): string | null {
  return typeof id === "string" && LIST_ID_PATTERN.test(id) ? id : null;
}

function shownEntry(row: TimeEntry): TimeEntry {
  return { id: row.id, taskId: row.taskId, minutes: row.minutes, date: row.date };
}

function shownTimer(row: TaskTimer): TaskTimer {
  return { taskId: row.taskId, startedAt: row.startedAt };
}

async function standInClock(path: string): Promise<Date> {
  const value = await readStandInValue(path, "taskTimeNow");
  if (typeof value === "string") {
    const parsed = Date.parse(value);
    if (Number.isFinite(parsed)) return new Date(parsed);
  }
  return new Date();
}

function minutesBetween(startedAt: string, clock: Date): number {
  return Math.max(0, Math.floor((clock.getTime() - Date.parse(startedAt)) / 60000));
}

export function createTaskTimeService(): TaskTimeService {
  const serialise = standInWriteQueue();

  return {
    async list() {
      return runTaskTime("read", async (setting, path) => {
        if (path !== null) {
          const clock = await standInClock(path);
          const entries = [...standInEntries(await readStandInList(path, ENTRIES_KEY))]
            .reverse()
            .sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));
          const timers = [...standInTimers(await readStandInList(path, TIMERS_KEY))].sort((a, b) =>
            a.startedAt < b.startedAt ? -1 : a.startedAt > b.startedAt ? 1 : 0,
          );
          return { entries, timers, now: clock.toISOString() };
        }
        const now = new Date().toISOString();
        const client = clientFor(setting);
        const entries = await client.unsafe<TimeEntry[]>(TIME_ENTRIES_LIST_SQL);
        const timers = await client.unsafe<TaskTimer[]>(TIME_TIMERS_LIST_SQL);
        return { entries: [...entries].map(shownEntry), timers: [...timers].map(shownTimer), now };
      });
    },

    async add(body) {
      if (!isObject(body) || !hasOnlyKeys(body, ["taskId", "minutes", "date"])) return { problem: "invalid" };
      const taskId = checkedId(body.taskId);
      if (
        taskId === null ||
        !(typeof body.minutes === "number" || body.minutes === null) ||
        typeof body.date !== "string"
      ) {
        return { problem: "invalid" };
      }
      const checkedMinutes = checkMinutes(body.minutes);
      if (!checkedMinutes.ok) return { problem: checkedMinutes.problem };
      const minutes = checkedMinutes.minutes;
      const dateText = body.date;
      return runTaskTime("write", async (setting, path) => {
        const id = randomUUID();
        if (path !== null) {
          return serialise(async () => {
            const clock = await standInClock(path);
            const checkedDay = checkEntryDay(dateText, singaporeDay(clock));
            if (!checkedDay.ok) return { problem: checkedDay.problem };
            const tasks = await readStandInList(path, TASKS_KEY);
            if (!tasks.some((task) => isObject(task) && task.id === taskId)) return { problem: "not-found" as const };
            const stored = standInEntries(await readStandInList(path, ENTRIES_KEY));
            if (stored.filter((entry) => entry.taskId === taskId).length >= ENTRY_LIMIT) {
              return { problem: "too-many" as const };
            }
            const entry: TimeEntry = { id, taskId, minutes, date: checkedDay.day };
            await writeStandInList(path, ENTRIES_KEY, [...stored, entry]);
            return { entry };
          });
        }
        const checkedDay = checkEntryDay(dateText, singaporeDay(new Date()));
        if (!checkedDay.ok) return { problem: checkedDay.problem };
        const day = checkedDay.day;
        return clientFor(setting).begin(async (tx) => {
          const task = await tx.unsafe<{ id: string }[]>(TIME_TASK_LOCK_SQL, [taskId]);
          if (task.length === 0) return { problem: "not-found" as const };
          const counted = await tx.unsafe<{ count: number }[]>(TIME_COUNT_SQL, [taskId]);
          if (countedRows(counted) >= ENTRY_LIMIT) return { problem: "too-many" as const };
          const rows = await tx.unsafe<TimeEntry[]>(TIME_ENTRY_INSERT_SQL, [id, taskId, minutes, day]);
          return { entry: shownEntry(rows[0]) };
        });
      });
    },

    async start(taskIdValue) {
      const taskId = checkedId(taskIdValue);
      if (taskId === null) return { problem: "invalid" };
      return runTaskTime("write", async (setting, path) => {
        if (path !== null) {
          return serialise(async () => {
            const clock = await standInClock(path);
            const tasks = await readStandInList(path, TASKS_KEY);
            if (!tasks.some((task) => isObject(task) && task.id === taskId)) return { problem: "not-found" as const };
            const stored = standInTimers(await readStandInList(path, TIMERS_KEY));
            if (stored.some((timer) => timer.taskId === taskId)) return { problem: "timer-running" as const };
            const now = clock.toISOString();
            const timer: TaskTimer = { taskId, startedAt: now };
            await writeStandInList(path, TIMERS_KEY, [...stored, timer]);
            return { timer, now };
          });
        }
        const now = new Date().toISOString();
        return clientFor(setting).begin(async (tx) => {
          const task = await tx.unsafe<{ id: string }[]>(TIME_TASK_LOCK_SQL, [taskId]);
          if (task.length === 0) return { problem: "not-found" as const };
          const rows = await tx.unsafe<TaskTimer[]>(TIMER_START_SQL, [taskId, now]);
          if (rows.length === 0) return { problem: "timer-running" as const };
          return { timer: shownTimer(rows[0]), now };
        });
      });
    },

    async stop(taskIdValue) {
      const taskId = checkedId(taskIdValue);
      if (taskId === null) return { problem: "invalid" };
      return runTaskTime("write", async (setting, path) => {
        const id = randomUUID();
        if (path !== null) {
          return serialise(async () => {
            const clock = await standInClock(path);
            const tasks = await readStandInList(path, TASKS_KEY);
            if (!tasks.some((task) => isObject(task) && task.id === taskId)) return { problem: "not-found" as const };
            const timers = standInTimers(await readStandInList(path, TIMERS_KEY));
            const timer = timers.find((candidate) => candidate.taskId === taskId);
            if (timer === undefined) return { problem: "not-found" as const };
            const stored = standInEntries(await readStandInList(path, ENTRIES_KEY));
            if (stored.filter((entry) => entry.taskId === taskId).length >= ENTRY_LIMIT) {
              return { problem: "too-many" as const };
            }
            const entry: TimeEntry = {
              id,
              taskId,
              minutes: minutesBetween(timer.startedAt, clock),
              date: singaporeDay(new Date(Date.parse(timer.startedAt))),
            };
            await writeStandInList(path, ENTRIES_KEY, [...stored, entry]);
            await writeStandInList(
              path,
              TIMERS_KEY,
              timers.filter((candidate) => candidate.taskId !== taskId),
            );
            return { entry };
          });
        }
        const clock = new Date();
        return clientFor(setting).begin(async (tx) => {
          const task = await tx.unsafe<{ id: string }[]>(TIME_TASK_LOCK_SQL, [taskId]);
          if (task.length === 0) return { problem: "not-found" as const };
          const started = await tx.unsafe<{ startedAt: string }[]>(TIMER_READ_SQL, [taskId]);
          if (started.length === 0) return { problem: "not-found" as const };
          const counted = await tx.unsafe<{ count: number }[]>(TIME_COUNT_SQL, [taskId]);
          if (countedRows(counted) >= ENTRY_LIMIT) return { problem: "too-many" as const };
          const startedAt = started[0].startedAt;
          const rows = await tx.unsafe<TimeEntry[]>(TIME_ENTRY_INSERT_SQL, [
            id,
            taskId,
            minutesBetween(startedAt, clock),
            singaporeDay(new Date(Date.parse(startedAt))),
          ]);
          await tx.unsafe(TIMER_DELETE_SQL, [taskId]);
          return { entry: shownEntry(rows[0]) };
        });
      });
    },

    async removeEntry(idValue) {
      const entryId = checkedId(idValue);
      if (entryId === null) return "invalid";
      return runTaskTime("write", async (setting, path) => {
        if (path !== null) {
          return serialise(async () => {
            const stored = standInEntries(await readStandInList(path, ENTRIES_KEY));
            if (!stored.some((entry) => entry.id === entryId)) return "not-found" as const;
            await writeStandInList(
              path,
              ENTRIES_KEY,
              stored.filter((entry) => entry.id !== entryId),
            );
            return "deleted" as const;
          });
        }
        const rows = await clientFor(setting).unsafe<{ id: string }[]>(TIME_ENTRY_DELETE_SQL, [entryId]);
        return rows.length > 0 ? ("deleted" as const) : ("not-found" as const);
      });
    },
  };
}
