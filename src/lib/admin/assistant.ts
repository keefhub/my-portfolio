import { suggestedKeys } from "@/lib/admin/assistantSuggest";
import { typedIn } from "@/lib/admin/assistantText";
import type { ReaderContext } from "@/lib/admin/assistantFamily";
import type { ModelReply } from "@/lib/admin/assistantParse";
import { firstProblem, readGuarded } from "@/lib/admin/assistantReader";
import type { TaskDeletion, TaskEdit } from "@/lib/admin/assistantTaskState";
import { isDayText, shiftDay } from "@/lib/admin/calendar";
import { CHECKLIST_ITEM_LIMIT, checkItemText, checklistProblemMessage } from "@/lib/admin/taskChecklist";
import { checkTagName, tagKey, tagProblemMessage } from "@/lib/admin/taskTags";
import { DEFAULT_PRIORITY, TASK_PRIORITIES, checkTaskValues, taskProblemMessage } from "@/lib/admin/tasks";
import type { TaskField, TaskPriority } from "@/lib/admin/tasks";
import { isBoolean, isNumber, isObject, isString, isStringList, nullable, oneOf, optional, pick, type Guard } from "@/lib/admin/wire";

// The rules of the assistant that adds one task: what an instruction may be, and how the model's reply becomes a
// checked proposal or a plain message. Client-safe: it reads nothing, sends nothing and logs nothing.

export const ASSISTANT_INSTRUCTION_LIMIT = 2000;

export const ASSISTANT_MESSAGES = {
  cannot: "The assistant cannot do that yet. It can add, change or delete a task, a certification, an experience entry, a project or a tech stack category, change the profile, draft, change or delete a blog post, add, change or delete a study note, add, change or delete a subscription, add, rename or delete a subscription tag or set a subscription's tag, add, rename or delete a spending card, set the monthly income or record a card's or Cash's spending for a month, add, change or delete a friend repayment, and answer questions about the subscriptions, tags, cards, income and repayments.",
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
  suggested?: string[];
};

export const MESSAGE_REASONS = ["cannot", "unclear", "rule", "ambiguous", "not-found", "nothing", "ask", "answer"] as const;
export type MessageReason = (typeof MESSAGE_REASONS)[number];

export type AssistantMessage = {
  kind: "message";
  reason: MessageReason;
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

const UNCLEAR: AssistantReply = { kind: "message", reason: "unclear", text: ASSISTANT_MESSAGES.unclear };

function rule(text: string): AssistantReply {
  return { kind: "message", reason: "rule", text };
}

export type Due = null | { date: string } | { weekday: Weekday } | { relative: "today" | "tomorrow" };

const isWeekday = oneOf(WEEKDAYS);

export function readDue(value: unknown): { ok: true; due: Due } | { ok: false } {
  if (value === undefined || value === null) return { ok: true, due: null };
  if (!isObject(value)) return { ok: false };
  if (typeof value.date === "string") return { ok: true, due: { date: value.date } };
  const weekday = value.weekday;
  if (isWeekday(weekday)) return { ok: true, due: { weekday } };
  if (value.relative === "today" || value.relative === "tomorrow") return { ok: true, due: { relative: value.relative } };
  return { ok: false };
}

export function dueDay(due: Due, today: string): string | null {
  if (due === null) return null;
  if ("date" in due) return due.date;
  if ("weekday" in due) return resolveWeekday(today, due.weekday);
  return due.relative === "today" ? today : shiftDay(today, 1);
}

const TASK_FIELD_ORDER: TaskField[] = ["title", "description", "dueDate", "points"];

const isDue = (value: unknown): value is unknown => readDue(value).ok;

// The fields of a task reply; a key it does not name is ignored.
const taskReply = pick({
  title: isString,
  description: optional(nullable(isString)),
  priority: optional(nullable(isString)),
  points: optional(nullable(isNumber)),
  due: isDue,
  tags: optional(isStringList),
  checklist: optional(isStringList),
  more: optional(isBoolean),
});

const isPriority = oneOf(TASK_PRIORITIES);

// The kinds the task reader accepts: a task to add, and the refusal.
export const TASK_KIND = "task";
export const CANNOT_KIND = "cannot";
export const TASK_KINDS: readonly string[] = [TASK_KIND, CANNOT_KIND];

// The fields of a task reply with its due day read, or null when the reply is not a task.
function readTask(reply: ModelReply): { fields: GuardedTask; due: Due } | null {
  const { value } = reply;
  if (!isObject(value) || value.kind !== TASK_KIND || !taskReply(value)) return null;
  const due = readDue(value.due);
  return due.ok ? { fields: value, due: due.due } : null;
}

type GuardedTask = typeof taskReply extends Guard<infer T> ? T : never;

// A reply that could not be parsed has no value and is unclear here, as is every kind no other module reads.
export function readModelReply(reply: ModelReply, context: Pick<ReaderContext, "instruction" | "today" | "tagNames">): AssistantReply {
  if (isObject(reply.value) && reply.value.kind === CANNOT_KIND) return { kind: "message", reason: "cannot", text: ASSISTANT_MESSAGES.cannot };
  return readGuarded(
    {
      parse: readTask,
      texts: ({ fields }) => [fields.title, fields.description ?? "", ...(fields.tags ?? []), ...(fields.checklist ?? [])],
      marks: true,
      unclear: UNCLEAR,
      safe: false,
      build: ({ fields, due }, ctx): AssistantReply => buildProposal(fields, due, ctx),
    },
    reply,
    context,
  );
}

function buildProposal(fields: GuardedTask, due: Due, context: { instruction: string; today: string; tagNames: readonly string[] }): AssistantReply {
  const { title, description, priority, points, tags, checklist, more } = fields;
  const tagList = tags ?? [];
  const items = checklist ?? [];

  const checked = checkTaskValues({
    title,
    description: description ?? "",
    priority: DEFAULT_PRIORITY,
    dueDate: dueDay(due, context.today),
    points: points ?? null,
  });
  if (!checked.ok) {
    const problem = firstProblem(TASK_FIELD_ORDER, checked.problems);
    return problem === null ? UNCLEAR : rule(taskProblemMessage(problem));
  }

  const lowered = typeof priority === "string" ? priority.toLowerCase() : null;
  if (lowered !== null && !isPriority(lowered)) return rule(ASSISTANT_MESSAGES.priority);

  const proposalTags: ProposalTag[] = [];
  const seen = new Set<string>();
  for (const name of tagList) {
    const tag = checkTagName(name, []);
    if (!tag.ok) return rule(tagProblemMessage(tag.problem));
    const key = tagKey(tag.name);
    if (seen.has(key)) continue;
    seen.add(key);
    const existing = context.tagNames.find((known) => tagKey(known) === key);
    if (existing !== undefined) proposalTags.push({ name: existing, isNew: false });
    else if (typedIn(context.instruction)(tag.name)) proposalTags.push({ name: tag.name, isNew: true });
  }

  if (items.length > CHECKLIST_ITEM_LIMIT) return rule(checklistProblemMessage("too-many"));
  const proposalItems: string[] = [];
  for (const item of items) {
    const checkedItem = checkItemText(item);
    if (!checkedItem.ok) return rule(checklistProblemMessage(checkedItem.problem));
    proposalItems.push(checkedItem.text);
  }

  const proposal: TaskProposal = {
    title: checked.values.title,
    description: checked.values.description,
    priority: lowered,
    points: checked.values.points ?? null,
    dueDate: checked.values.dueDate,
    tags: proposalTags,
    checklist: proposalItems,
  };
  const suggested = suggestedKeys(
    "task",
    {
      title: proposal.title,
      description: proposal.description,
      priority: lowered,
      points: proposal.points,
      dueDate: due,
      tags: proposalTags.map((tag) => tag.name),
      checklist: proposalItems,
    },
    context.instruction,
  );
  if (suggested.length > 0) proposal.suggested = suggested;
  return { kind: "proposal", proposal, more: more ?? false };
}
