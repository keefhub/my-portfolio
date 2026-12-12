import { formatDay, shiftDay } from "@/lib/admin/calendar";
import { nextRenewal } from "@/lib/admin/subscriptionRenewal";
import { type Subscription } from "@/lib/admin/subscriptions";
import { dueState } from "@/lib/admin/taskDue";
import { type Task } from "@/lib/admin/tasks";

// The rules of the daily task reminder: which tasks count, the text of the notification and the shapes of the two secrets.

export const REMINDER_TITLES_SHOWN = 5;
export const REMINDER_TITLE_LIMIT = 60;
export const REMINDER_BOARD_URL = "/bright-warm-greenhouse/";
export const SECRET_MIN_LENGTH = 16;

export type DueItem = { title: string; dueDate: string };
export type ReminderPayload = { title: string; body: string; url: string };

export const RENEWAL_REMINDER_DAYS = 3;
export type RenewalItem = { name: string; inDays: 0 | 3 };

export function dueItemsOf(tasks: readonly Task[], doneColumnId: string | null, today: string): DueItem[] {
  const items: DueItem[] = [];
  for (const task of tasks) {
    if (task.dueDate === null) continue;
    if (dueState(task, doneColumnId, today) === null) continue;
    items.push({ title: task.title, dueDate: task.dueDate });
  }
  return items
    .map((item, index) => ({ item, index }))
    .sort((a, b) => (a.item.dueDate < b.item.dueDate ? -1 : a.item.dueDate > b.item.dueDate ? 1 : a.index - b.index))
    .map((entry) => entry.item);
}

export function shortTitle(title: string): string {
  const flat = title.replace(/\s+/g, " ").trim();
  const points = Array.from(flat);
  if (points.length <= REMINDER_TITLE_LIMIT) return flat;
  return points.slice(0, REMINDER_TITLE_LIMIT - 1).join("") + "…";
}

export function payloadOf(items: readonly DueItem[]): ReminderPayload | null {
  if (items.length === 0) return null;
  const lines = items.slice(0, REMINDER_TITLES_SHOWN).map((item) => shortTitle(item.title) + " (due " + formatDay(item.dueDate) + ")");
  const extra = items.length - REMINDER_TITLES_SHOWN;
  if (extra === 1) lines.push("and 1 more is due");
  else if (extra > 1) lines.push("and " + extra + " more are due");
  const title = items.length === 1 ? "1 task overdue or due today" : items.length + " tasks overdue or due today";
  return { title, body: lines.join("\n"), url: REMINDER_BOARD_URL };
}

export function renewalsDueOf(subscriptions: readonly Subscription[], today: string): RenewalItem[] {
  const ahead = shiftDay(today, RENEWAL_REMINDER_DAYS);
  const now: RenewalItem[] = [];
  const soon: RenewalItem[] = [];
  for (const sub of subscriptions) {
    const next = nextRenewal(sub, today);
    if (next === today) now.push({ name: sub.name, inDays: 0 });
    else if (next === ahead) soon.push({ name: sub.name, inDays: 3 });
  }
  return [...now, ...soon];
}

export function reminderPayloadOf(items: readonly DueItem[], renewals: readonly RenewalItem[]): ReminderPayload | null {
  const tasks = payloadOf(items);
  if (renewals.length === 0) return tasks;
  const lines = renewals.map((r) => shortTitle(r.name) + (r.inDays === 0 ? " renews today" : " renews in 3 days"));
  const renewalTitle = renewals.length === 1 ? "1 subscription renewing" : renewals.length + " subscriptions renewing";
  if (tasks === null) return { title: renewalTitle, body: lines.join("\n"), url: REMINDER_BOARD_URL };
  return { title: tasks.title + " and " + renewalTitle, body: [tasks.body, ...lines].join("\n"), url: REMINDER_BOARD_URL };
}

export function secretOf(raw: string | undefined): string | null {
  if (typeof raw !== "string") return null;
  const text = raw.trim();
  return text.length < SECRET_MIN_LENGTH ? null : text;
}

export function bearerOf(header: string | null | undefined): string | null {
  if (typeof header !== "string" || !header.startsWith("Bearer ")) return null;
  const rest = header.slice("Bearer ".length).trim();
  return rest === "" ? null : rest;
}

export function privateKeyOf(raw: string | undefined): string | null {
  if (typeof raw !== "string") return null;
  const text = raw.trim();
  return /^[A-Za-z0-9_-]{43}$/.test(text) ? text : null;
}
