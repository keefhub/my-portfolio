import type { TaskDeletion, TaskEdit } from "@/lib/admin/assistantEdit";
import { isDayText, shiftDay } from "@/lib/admin/calendar";
import { CHECKLIST_ITEM_LIMIT, checkItemText, checklistProblemMessage } from "@/lib/admin/taskChecklist";
import { checkTagName, tagKey, tagProblemMessage } from "@/lib/admin/taskTags";
import { DEFAULT_PRIORITY, TASK_PRIORITIES, checkTaskValues, taskProblemMessage } from "@/lib/admin/tasks";
import type { TaskField, TaskPriority, TaskProblem } from "@/lib/admin/tasks";

// The rules of the assistant that adds one task: what an instruction may be, and how the model's reply becomes a
// checked proposal or a plain message. Client-safe: it reads nothing, sends nothing and logs nothing.

export const ASSISTANT_INSTRUCTION_LIMIT = 2000;

export const ASSISTANT_MESSAGES = {
  cannot: "The assistant cannot do that yet. It can add, change or delete a task, a certification, an experience entry, a project or a tech stack category, change the profile, draft, change or delete a blog post, and add, change or delete a study note.",
  unavailable: "The assistant is not available right now. Nothing was changed.",
  unclear: "The assistant could not prepare a task from that. Nothing was changed. Try rewording it.",
  more: "Only the first task is proposed. Ask for the others after you approve it.",
  notSaved: "The task was not saved. Try again.",
  partial: "The task was saved, but its tags or checklist were not. Open the Tasks board to finish it.",
  added: "Task added to the Tasks board.",
  priority: "Priority must be low, medium, high or urgent.",
  working: "Preparing a proposal",
} as const;

export type ProposalTag = { name: string; isNew: boolean };

export type TaskProposal = {
  title: string;
  description: string;
  priority: TaskPriority | null;
  points: number | null;
  dueDate: string | null;
  tags: ProposalTag[];
  checklist: string[];
};

export type AssistantMessage = {
  kind: "message";
  reason: "cannot" | "unclear" | "rule" | "ambiguous" | "not-found" | "nothing";
  text: string;
};

export type AssistantReply = { kind: "proposal"; proposal: TaskProposal; more: boolean } | AssistantMessage;

// What the route can answer: the client-visible reply plus the two checked change kinds.
export type AssistantServerReply =
  | AssistantReply
  | { kind: "edit"; edit: TaskEdit }
  | { kind: "delete"; deletion: TaskDeletion };

export const WEEKDAYS = ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"] as const;
export type Weekday = (typeof WEEKDAYS)[number];

// 0 = Sunday, from the UTC parts of the day text.
export function dayOfWeek(day: string): number {
  return new Date(Date.UTC(Number(day.slice(0, 4)), Number(day.slice(5, 7)) - 1, Number(day.slice(8, 10)))).getUTCDay();
}

const SUNDAY_FIRST: readonly Weekday[] = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];

// The day 1 to 7 days after `today` that has the weekday (the weekday of `today` itself gives a week later).
export function resolveWeekday(today: string, weekday: Weekday): string {
  const ahead = (SUNDAY_FIRST.indexOf(weekday) - dayOfWeek(today) + 7) % 7;
  return shiftDay(today, ahead === 0 ? 7 : ahead);
}

// The trimmed instruction, or null when it is not 1 to 2000 characters or holds a NUL character.
export function checkInstruction(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const text = value.trim();
  if (text === "" || text.includes("\u0000")) return null;
  return Array.from(text).length > ASSISTANT_INSTRUCTION_LIMIT ? null : text;
}

type Context = { today: string; tagNames: readonly string[]; instruction: string };

const UNCLEAR: AssistantReply = { kind: "message", reason: "unclear", text: ASSISTANT_MESSAGES.unclear };
const PICTOGRAPH = /\p{Extended_Pictographic}/u;

function rule(text: string): AssistantReply {
  return { kind: "message", reason: "rule", text };
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function isStringList(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((item) => typeof item === "string");
}

export type Due = null | { date: string } | { weekday: Weekday } | { relative: "today" | "tomorrow" };

export function readDue(value: unknown): { ok: true; due: Due } | { ok: false } {
  if (value === undefined || value === null) return { ok: true, due: null };
  if (!isRecord(value)) return { ok: false };
  if (typeof value.date === "string") return { ok: true, due: { date: value.date } };
  if (typeof value.weekday === "string" && (WEEKDAYS as readonly string[]).includes(value.weekday)) {
    return { ok: true, due: { weekday: value.weekday as Weekday } };
  }
  if (value.relative === "today" || value.relative === "tomorrow") return { ok: true, due: { relative: value.relative } };
  return { ok: false };
}

export function dueDay(due: Due, today: string): string | null {
  if (due === null) return null;
  if ("date" in due) return due.date;
  if ("weekday" in due) return resolveWeekday(today, due.weekday);
  return due.relative === "today" ? today : shiftDay(today, 1);
}

export function hasForeignPictograph(text: string, instruction: string): boolean {
  for (const character of Array.from(text)) {
    if (PICTOGRAPH.test(character) && !instruction.includes(character)) return true;
  }
  return false;
}

const TASK_FIELD_ORDER: TaskField[] = ["title", "description", "dueDate", "points"];

export function readModelReply(text: string, context: Context): AssistantReply {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text.trim());
  } catch {
    return UNCLEAR;
  }
  if (!isRecord(parsed)) return UNCLEAR;
  if (parsed.kind === "cannot") return { kind: "message", reason: "cannot", text: ASSISTANT_MESSAGES.cannot };
  if (parsed.kind !== "task") return UNCLEAR;

  const { title, description, priority, points, due, tags, checklist, more } = parsed;
  if (typeof title !== "string") return UNCLEAR;
  if (description !== undefined && description !== null && typeof description !== "string") return UNCLEAR;
  if (priority !== undefined && priority !== null && typeof priority !== "string") return UNCLEAR;
  if (points !== undefined && points !== null && typeof points !== "number") return UNCLEAR;
  if (tags !== undefined && !isStringList(tags)) return UNCLEAR;
  if (checklist !== undefined && !isStringList(checklist)) return UNCLEAR;
  if (more !== undefined && typeof more !== "boolean") return UNCLEAR;
  const readDueValue = readDue(due);
  if (!readDueValue.ok) return UNCLEAR;

  const tagList = tags ?? [];
  const items = checklist ?? [];
  const words = [title, description ?? "", ...tagList, ...items];
  if (words.some((word) => hasForeignPictograph(word, context.instruction))) return UNCLEAR;

  const checked = checkTaskValues({
    title,
    description: description ?? "",
    priority: DEFAULT_PRIORITY,
    dueDate: dueDay(readDueValue.due, context.today),
    points: points ?? null,
  });
  if (!checked.ok) {
    const field = TASK_FIELD_ORDER.find((name) => checked.problems[name] !== undefined) as TaskField;
    return rule(taskProblemMessage(checked.problems[field] as TaskProblem));
  }

  const lowered = typeof priority === "string" ? priority.toLowerCase() : null;
  if (lowered !== null && !(TASK_PRIORITIES as readonly string[]).includes(lowered)) return rule(ASSISTANT_MESSAGES.priority);

  const proposalTags: ProposalTag[] = [];
  const seen = new Set<string>();
  for (const name of tagList) {
    const tag = checkTagName(name, []);
    if (!tag.ok) return rule(tagProblemMessage(tag.problem));
    const key = tagKey(tag.name);
    if (seen.has(key)) continue;
    seen.add(key);
    const existing = context.tagNames.find((known) => tagKey(known) === key);
    proposalTags.push(existing !== undefined ? { name: existing, isNew: false } : { name: tag.name, isNew: true });
  }

  if (items.length > CHECKLIST_ITEM_LIMIT) return rule(checklistProblemMessage("too-many"));
  const proposalItems: string[] = [];
  for (const item of items) {
    const checkedItem = checkItemText(item);
    if (!checkedItem.ok) return rule(checklistProblemMessage(checkedItem.problem));
    proposalItems.push(checkedItem.text);
  }

  return {
    kind: "proposal",
    proposal: {
      title: checked.values.title,
      description: checked.values.description,
      priority: lowered as TaskPriority | null,
      points: checked.values.points ?? null,
      dueDate: checked.values.dueDate,
      tags: proposalTags,
      checklist: proposalItems,
    },
    more: more ?? false,
  };
}
