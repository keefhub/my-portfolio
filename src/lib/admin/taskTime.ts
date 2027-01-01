// The rules of the time spent on a task: limits, checks, messages, formats and the placement of a new entry.
// Client-safe: it is used by the server and by the browser. The Singapore day comes from the one shared helper.
import { formatDay, isDayText } from "./calendar";
import { singaporeDay } from "./singaporeDay";

export type TimeEntry = { id: string; taskId: string; minutes: number; date: string };
export type TaskTimer = { taskId: string; startedAt: string };
export const MINUTES_PROBLEMS = ["minutes-required", "minutes-not-whole", "minutes-too-small", "minutes-too-large"] as const;
export const DAY_PROBLEMS = ["date-required", "date-invalid", "date-in-future"] as const;
export type MinutesProblem = (typeof MINUTES_PROBLEMS)[number];
export type DayProblem = (typeof DAY_PROBLEMS)[number];
export type TimeProblem = MinutesProblem | DayProblem | "too-many" | "timer-running";
export type TimeClock = { serverMs: number; clientMs: number };

export const MINUTES_LIMIT = 1440;
export const ENTRY_LIMIT = 500;

export function checkMinutes(value: number | null): { ok: true; minutes: number } | { ok: false; problem: MinutesProblem } {
  if (value === null) return { ok: false, problem: "minutes-required" };
  if (!Number.isFinite(value)) return { ok: false, problem: "minutes-too-large" };
  if (!Number.isInteger(value)) return { ok: false, problem: "minutes-not-whole" };
  if (value < 1) return { ok: false, problem: "minutes-too-small" };
  if (value > MINUTES_LIMIT) return { ok: false, problem: "minutes-too-large" };
  return { ok: true, minutes: value };
}

export function minutesFromText(text: string): { ok: true; minutes: number } | { ok: false; problem: MinutesProblem } {
  const trimmed = text.trim();
  if (trimmed === "") return { ok: false, problem: "minutes-required" };
  if (!/^[+-]?\d+(\.\d+)?$/.test(trimmed)) return { ok: false, problem: "minutes-not-whole" };
  return checkMinutes(Number(trimmed));
}

export function checkEntryDay(day: string, today: string | null): { ok: true; day: string } | { ok: false; problem: DayProblem } {
  const trimmed = day.trim();
  if (trimmed === "") return { ok: false, problem: "date-required" };
  if (!isDayText(trimmed)) return { ok: false, problem: "date-invalid" };
  if (today !== null && trimmed > today) return { ok: false, problem: "date-in-future" };
  return { ok: true, day: trimmed };
}

export function timeProblemMessage(problem: TimeProblem): string {
  switch (problem) {
    case "minutes-required":
      return "Enter the minutes spent.";
    case "minutes-too-small":
      return "Enter at least 1 minute.";
    case "minutes-not-whole":
      return "Enter whole minutes.";
    case "minutes-too-large":
      return "One entry can be at most 1440 minutes (24 hours).";
    case "date-required":
      return "Enter the date.";
    case "date-invalid":
      return "Enter a real date.";
    case "date-in-future":
      return "The date cannot be in the future.";
    case "too-many":
      return "A task can hold at most 500 time entries.";
    case "timer-running":
      return "A timer is already running on this task.";
  }
}

export const TIME_MESSAGES: { saveFailed: string; deleteFailed: string; empty: string } = {
  saveFailed: "The time could not be saved. Try again.",
  deleteFailed: "The time entry could not be deleted. Try again.",
  empty: "No time entries yet.",
};

export function formatMinutes(minutes: number): string {
  if (minutes === 0) return "Less than 1 min";
  if (minutes < 60) return `${minutes} min`;
  return `${Math.floor(minutes / 60)} h ${minutes % 60} min`;
}

export function formatTotal(minutes: number): string {
  return minutes === 0 ? "0 min" : formatMinutes(minutes);
}

export function totalMinutes(entries: readonly TimeEntry[]): number {
  return entries.reduce((sum, entry) => sum + entry.minutes, 0);
}

export function timeSpentText(minutes: number): string {
  return `Time spent: ${formatTotal(minutes)}`;
}

export function cardTimeText(minutes: number): string {
  return `${formatTotal(minutes)} spent`;
}

export function timerRunningText(elapsed: number): string {
  return `Timer running: ${formatTotal(elapsed)}`;
}

export function timeDeleteQuestion(entry: TimeEntry): string {
  return `Delete the time entry "${formatMinutes(entry.minutes)} on ${formatDay(entry.date)}" permanently? This cannot be undone.`;
}

export function entriesOfTask(entries: readonly TimeEntry[], taskId: string): TimeEntry[] {
  return entries.filter((entry) => entry.taskId === taskId);
}

export function timerOfTask(timers: readonly TaskTimer[], taskId: string): TaskTimer | null {
  return timers.find((timer) => timer.taskId === taskId) ?? null;
}

// The new entry goes before the first entry whose date is the same or earlier: the order the route answers.
export function placeEntry(entries: readonly TimeEntry[], entry: TimeEntry): TimeEntry[] {
  const at = entries.findIndex((other) => other.date <= entry.date);
  if (at === -1) return [...entries, entry];
  return [...entries.slice(0, at), entry, ...entries.slice(at)];
}

// Whole minutes since the stored start. A nowMs older than the clock's clientMs counts as clientMs.
export function elapsedMinutes(startedAt: string, clock: TimeClock, nowMs: number): number {
  return Math.max(0, Math.floor((clock.serverMs + (Math.max(nowMs, clock.clientMs) - clock.clientMs) - Date.parse(startedAt)) / 60000));
}

export function dayOfMs(ms: number): string {
  return singaporeDay(new Date(ms));
}
