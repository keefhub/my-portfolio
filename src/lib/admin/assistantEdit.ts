import { ASSISTANT_MESSAGES, dueDay, givenDue, isDue, taskSuggested } from "@/lib/admin/assistant";
import type { AssistantServerReply } from "@/lib/admin/assistant";
import { findTarget, firstProblem, heardOf, notFoundText, nothingText, readGuarded, type Heard } from "@/lib/admin/assistantReader";
import type { FromEntry, ModelReply } from "@/lib/admin/assistantParse";
import type { ReaderContext, ReplyFamily } from "@/lib/admin/assistantFamily";
import { byLinkKey, byTagKey, linkKey, norm, sameState, stateOf } from "@/lib/admin/assistantTaskState";
import type { BoardData, LinkRow, TaskCore, TaskState } from "@/lib/admin/assistantTaskState";
import { factQuestion, missingQuestion, pickFrom } from "@/lib/admin/assistantQuestion";
import type { PickState } from "@/lib/admin/assistantQuestion";
import { typedIn, which as whichText } from "@/lib/admin/assistantText";
import { marksOf, readFacts, suggestedBeside, type FactRecord, type FactsOf, type ReadFactsResult } from "@/lib/admin/assistantWorkedOut";
import { suggestedKeys } from "@/lib/admin/assistantSuggest";
import { CHECKLIST_ITEM_LIMIT, checkItemText, checklistProblemMessage } from "@/lib/admin/taskChecklist";
import { LINK_LIMIT, LINK_MESSAGES } from "@/lib/admin/taskLinks";
import { isTaskRepeat } from "@/lib/admin/taskRepeat";
import { sprintKey } from "@/lib/admin/taskSprints";
import { checkTagName, tagKey, tagProblemMessage } from "@/lib/admin/taskTags";
import { TASK_PRIORITIES, checkTaskValues, taskProblemMessage } from "@/lib/admin/tasks";
import type { TaskField } from "@/lib/admin/tasks";
import { isObject, isString, isStringList, listOf, nullable, oneOf, optional, partial, pick, shape, isNumber, type Guard } from "@/lib/admin/wire";

// The rules of the assistant that changes or deletes one named task: finding the task, building its state before and
// after, and checking every task rule. Client-safe: it reads nothing, sends nothing and logs nothing.

export const EDIT_MESSAGES = {
  rejected: "Nothing was changed.",
  cancelled: "Nothing was deleted.",
  saved: "Task saved.",
  deleted: "Task deleted.",
  changed: "The task changed since the proposal was made. Nothing was saved. Ask again for a fresh proposal.",
  gone: "The task no longer exists. Nothing was saved.",
  changedDelete: "The task changed since the proposal was made. Nothing was deleted. Ask again for a fresh proposal.",
  goneDelete: "The task no longer exists. Nothing was deleted.",
  notSaved: "The task was not saved. Try again.",
  notDeleted: "The task was not deleted. Try again.",
  partial: "The task was only partly changed. Open the Tasks board to check it.",
  nothing: nothingText("task"),
  notFound(name: string): string {
    return notFoundText("task", name);
  },
  which(titles: readonly string[]): string {
    return whichText("task", titles, true);
  },
  sprintMissing(name: string): string {
    return `No sprint named "${name}" was found. Nothing was changed.`;
  },
  linkMissing(kind: "note" | "post", title: string): string {
    return `No ${kind} titled "${title}" was found. Nothing was changed.`;
  },
  linkAmbiguous(kind: "note" | "post", title: string): string {
    return `More than one ${kind} is titled "${title}". Nothing was changed.`;
  },
};

function editReplyOf(value: unknown): Record<string, unknown> | null {
  return isObject(value) && (value.kind === "edit" || value.kind === "delete") ? value : null;
}

function needsChoices(parsed: Record<string, unknown>): boolean {
  return parsed.kind === "edit" && Array.isArray(parsed.addLinks) && parsed.addLinks.length > 0;
}

const UNCLEAR: AssistantServerReply = { kind: "message", reason: "unclear", text: ASSISTANT_MESSAGES.unclear };
const TASK_FIELD_ORDER: TaskField[] = ["title", "description", "dueDate", "points"];
const PRIORITY_MESSAGE = "Priority must be low, medium, high or urgent.";
const isPriority = oneOf(TASK_PRIORITIES);

function rule(text: string): AssistantServerReply {
  return { kind: "message", reason: "rule", text };
}

// A name of a stored record that can be looked for: 1 to 200 characters.
function isName(value: unknown): value is string {
  if (typeof value !== "string") return false;
  const length = Array.from(value.trim()).length;
  return length >= 1 && length <= 200;
}

// What the model may change about a task, under set; a key it does not name makes the reply unclear.
const SET = partial({
  title: nullable(isString),
  description: nullable(isString),
  priority: nullable(isString),
  points: nullable(isNumber),
  due: isDue,
  sprint: nullable(isString),
  repeats: nullable(isTaskRepeat),
});

const EDIT_FIELDS = pick({
  set: optional(SET),
  addTags: optional(isStringList),
  removeTags: optional(isStringList),
  addChecklist: optional(isStringList),
  addLinks: optional(listOf(shape({ kind: oneOf(["note", "post"]), title: isString }))),
});

// Keys of set that take no null of their own: one stands only beside the words it quoted ("said, not understood").
const NEVER_EMPTY = ["title", "priority", "repeats"] as const;

// How each key of a task change is read from the owner's words. Links are read one by one (see readLinks).
const EDIT_FACTS: FactsOf<typeof EDIT_FIELDS> = {
  set: {
    title: "name",
    description: "drafted",
    priority: "choice",
    points: "number",
    due: { fact: "day", row: "dueDate" },
    sprint: "target",
    repeats: "choice",
  },
  addTags: "plain",
  removeTags: "plain",
  addChecklist: { fact: "drafted", row: "checklist" },
  addLinks: { kind: "plain", title: "target" },
};

// The board is read only for a reply that is an edit or a delete, with the link choices only when the edit asks for links.
export const editFamily: ReplyFamily<AssistantServerReply> = {
  cutOffKinds: [],
  facts: { edit: { name: "target", ...EDIT_FACTS }, delete: { name: "target" } },
  read: (reply, ctx) => readEditReply(reply, ctx),
};

type EditContext = Pick<ReaderContext, "instruction" | "today" | "readBoard" | "earlierFrom"> & Partial<PickState>;

function factsRead(facts: FactRecord, values: Record<string, unknown>, heard: Heard): ReadFactsResult {
  const { instruction: ownerWords, today, from, earlier } = heard;
  return readFacts({ facts, values, from, earlier, ownerWords, today, subject: "task" });
}

const ask = (text: string): AssistantServerReply => ({ kind: "message", reason: "ask", text });

// The task is found, and a delete answered, before the gate: an edit whose task is not found or is ambiguous answers so
// whatever its fields hold. The gate then guards the fields of an edit; an error in the build reaches the caller.
export async function readEditReply(reply: ModelReply, context: EditContext): Promise<AssistantServerReply> {
  const parsed = editReplyOf(reply.value);
  if (parsed === null) return UNCLEAR;
  const board = await context.readBoard(needsChoices(parsed));
  if (!isName(parsed.name)) return UNCLEAR;
  const heard = heardOf(context, reply.from);
  // The task is named by the owner's own words, or by the words the reply quoted.
  const named = factsRead({ name: "target" }, { name: parsed.name }, heard);
  if (named.absent.length > 0) return ask(missingQuestion("task", null, ["name"]));
  const name = String(named.values.name).trim();

  const state = Array.isArray(context.candidates) ? { pick: context.pick ?? null, candidates: context.candidates } : undefined;
  const found = pickFrom(findTarget(board.tasks, name, { names: (task) => [task.title], label: (task) => task.title, normalise: norm }), state);
  if (found.kind === "none") return { kind: "message", reason: "not-found", text: EDIT_MESSAGES.notFound(name) };
  if (found.kind === "many") return { kind: "message", reason: "ambiguous", text: EDIT_MESSAGES.which(found.labels) };
  const task = found.item;

  if (parsed.kind === "delete") return deletionOf(task.id, task.columnId, board);

  return readGuarded(
    {
      parse: () => (EDIT_FIELDS(parsed) && editShaped(parsed, heard.from) ? parsed : null),
      texts: ({ set = {}, addTags = [], removeTags = [], addChecklist = [] }) => [
        ...(typeof set.title === "string" ? [set.title] : []),
        ...(typeof set.description === "string" ? [set.description] : []),
        ...(typeof set.due === "string" ? [set.due] : []),
        ...addTags,
        ...addChecklist,
        ...removeTags,
      ],
      marks: true,
      unclear: UNCLEAR,
      safe: false,
      build: (fields): AssistantServerReply => buildEdit(task.id, fields, board, heard),
    },
    reply,
    context,
  );
}

type EditFields = typeof EDIT_FIELDS extends Guard<infer T> ? T : never;

// What the shape guard cannot say: no unexplained null, and a sprint or link name that can be looked for.
function editShaped({ set = {}, addLinks = [] }: EditFields, from: readonly FromEntry[]): boolean {
  return (
    NEVER_EMPTY.every((key) => set[key] !== null || from.some((entry) => entry.field === key)) &&
    (typeof set.sprint !== "string" || isName(set.sprint)) &&
    addLinks.every((request) => isName(request.title))
  );
}

type LinkRequest = NonNullable<EditFields["addLinks"]>[number];

// Each link named by the owner's words, or the one question for the first that is not. Quoted words that name no link
// stand for one only when one link is asked for.
function readLinks(requests: readonly LinkRequest[], heard: Heard): LinkRequest[] | AssistantServerReply {
  const from = heard.from
    .filter((entry) => entry.field === "addLinks" && (requests.length === 1 || typeof entry.value === "string"))
    .map((entry) => ({ ...entry, field: "link" }));
  const links: LinkRequest[] = [];
  for (const { kind, title } of requests) {
    const read = factsRead({ link: "target" }, { link: title }, { ...heard, from });
    if (read.absent.length > 0) return ask(missingQuestion(kind, null, ["name"]));
    links.push({ kind, title: String(read.values.link) });
  }
  return links;
}

function deletionOf(taskId: string, columnId: string, board: BoardData): AssistantServerReply {
  const before = stateOf(taskId, board);
  if (before === null) return UNCLEAR;
  const core: TaskCore = {
    title: before.title,
    description: before.description,
    priority: before.priority,
    dueDate: before.dueDate,
    points: before.points,
    columnId: before.columnId,
    finishedOn: before.finishedOn,
  };
  const column = board.columns.find((item) => item.id === columnId);
  return { kind: "delete", deletion: { taskId, before: core, columnName: column === undefined ? "" : column.name } };
}

type SetFields = NonNullable<EditFields["set"]>;

const isReply = (value: object): value is AssistantServerReply => "kind" in value;

// The apply* steps each put their part of the change on `after`, and answer the message that stops the change when one does.

// The sprint, the repeat choice and the links; answers the links that are new to the task.
function applySprintAndLinks(after: TaskState, set: SetFields, requests: readonly LinkRequest[], board: BoardData): LinkRow[] | AssistantServerReply {
  const sprintName = set.sprint;
  if (sprintName !== undefined) {
    if (sprintName === null) after.sprint = null;
    else {
      const sprint = board.sprints.find((item) => sprintKey(item.name) === sprintKey(sprintName));
      if (sprint === undefined) return rule(EDIT_MESSAGES.sprintMissing(sprintName.trim()));
      after.sprint = sprint.name;
    }
  }
  if (set.repeats !== undefined && set.repeats !== null) after.repeats = set.repeats;

  const addLinks: LinkRow[] = [];
  for (const request of requests) {
    const title = request.title.trim();
    const matches = board.choices.filter((choice) => choice.kind === request.kind && norm(choice.title) === norm(title));
    if (matches.length === 0) return rule(EDIT_MESSAGES.linkMissing(request.kind, title));
    if (matches.length > 1) return rule(EDIT_MESSAGES.linkAmbiguous(request.kind, title));
    const row: LinkRow = { kind: matches[0].kind, targetId: matches[0].targetId, title: matches[0].title };
    if (after.links.some((existing) => linkKey(existing) === linkKey(row))) continue;
    after.links.push(row);
    addLinks.push(row);
  }
  if (after.links.length > LINK_LIMIT) return rule(LINK_MESSAGES.tooMany);
  after.links.sort(byLinkKey);
  return addLinks;
}

type TagChange = { add: readonly string[]; remove: readonly string[] };

// Answers the names of the tags that are new to the board.
function applyTags(after: TaskState, change: TagChange, board: BoardData, instruction: string): string[] | AssistantServerReply {
  const newTags: string[] = [];
  const removed = new Set(change.remove.map(tagKey));
  after.tags = after.tags.filter((tag) => !removed.has(tagKey(tag)));
  for (const raw of change.add) {
    const tag = checkTagName(raw, []);
    if (!tag.ok) return rule(tagProblemMessage(tag.problem));
    const key = tagKey(tag.name);
    if (after.tags.some((existing) => tagKey(existing) === key)) continue;
    const known = board.tags.find((item) => tagKey(item.name) === key);
    if (known === undefined && !typedIn(instruction)(tag.name)) return ask(factQuestion("task", after.title, [], ["addTags"]));
    after.tags.push(known !== undefined ? known.name : tag.name);
    if (known === undefined) newTags.push(tag.name);
  }
  after.tags.sort(byTagKey);
  return newTags;
}

function applyChecklist(after: TaskState, items: readonly string[]): AssistantServerReply | null {
  for (const raw of items) {
    const item = checkItemText(raw);
    if (!item.ok) return rule(checklistProblemMessage(item.problem));
    after.checklist.push(item.text);
  }
  return after.checklist.length > CHECKLIST_ITEM_LIMIT ? rule(checklistProblemMessage("too-many")) : null;
}

// The title, description, priority, due day and points. A blank due value changes nothing; a null one clears the day.
function applyValues(after: TaskState, set: SetFields, today: string): AssistantServerReply | null {
  const due = set.due === undefined || set.due === "" ? undefined : givenDue(set.due);
  const checked = checkTaskValues({
    title: typeof set.title === "string" ? set.title : after.title,
    description: set.description !== undefined ? (set.description ?? "") : after.description,
    priority: after.priority,
    dueDate: due !== undefined ? dueDay(due, today) : after.dueDate,
    points: set.points !== undefined ? set.points : after.points,
  });
  if (!checked.ok) {
    const problem = firstProblem(TASK_FIELD_ORDER, checked.problems);
    return problem === null ? UNCLEAR : rule(taskProblemMessage(problem));
  }
  if (typeof set.priority === "string") {
    const lowered = set.priority.toLowerCase();
    if (!isPriority(lowered)) return rule(PRIORITY_MESSAGE);
    after.priority = lowered;
  }
  after.title = checked.values.title;
  after.description = checked.values.description;
  after.dueDate = checked.values.dueDate;
  after.points = checked.values.points ?? null;
  return null;
}

type Change = { read: ReadFactsResult; fields: Omit<EditFields, "addLinks">; requests: LinkRequest[] };

// Every value of the change read from the owner's words, or the one question about what was not.
function readChange(title: string, given: EditFields, heard: Heard): Change | AssistantServerReply {
  const { addLinks = [], ...rest } = given;
  const read = factsRead(EDIT_FACTS as FactRecord, rest, heard);
  if (read.unread.length > 0) return ask(factQuestion("task", title, read.unread, []));
  if (read.absent.includes("sprint")) return ask(missingQuestion("sprint", null, ["name"]));
  const requests = readLinks(addLinks, heard);
  if (!Array.isArray(requests)) return requests;
  return { read, fields: read.values as Change["fields"], requests };
}

function buildEdit(taskId: string, given: EditFields, board: BoardData, heard: Heard): AssistantServerReply {
  const { instruction, today } = heard;
  const before = stateOf(taskId, board);
  if (before === null) return UNCLEAR;
  const change = readChange(before.title, given, heard);
  if (isReply(change)) return change;
  const { read, fields, requests } = change;
  const set = fields.set ?? {};
  const after: TaskState = { ...before, tags: [...before.tags], checklist: [...before.checklist], links: [...before.links] };

  const addLinks = applySprintAndLinks(after, set, requests, board);
  if (!Array.isArray(addLinks)) return addLinks;
  const newTags = applyTags(after, { add: fields.addTags ?? [], remove: fields.removeTags ?? [] }, board, instruction);
  if (!Array.isArray(newTags)) return newTags;
  const stopped = applyChecklist(after, fields.addChecklist ?? []) ?? applyValues(after, set, today);
  if (stopped !== null) return stopped;

  if (sameState(before, after)) return { kind: "message", reason: "nothing", text: EDIT_MESSAGES.nothing };
  const added = after.tags.filter((tag) => !before.tags.some((old) => tagKey(old) === tagKey(tag)));
  const suggestedTags = suggestedKeys("task", { tags: added }, instruction);
  // Only a value that changes is marked "Suggested".
  const changed = [...read.suggested, ...suggestedTags].filter((key) => changedKey(key, before, after));
  const values = { ...after, tags: added, checklist: after.checklist.slice(before.checklist.length) };
  const suggested = suggestedBeside(taskSuggested(changed), read.worked, values, instruction);
  const edit = { taskId, before, after, newTags, addLinks, ...(suggested.length > 0 ? { suggested } : {}) };
  return { kind: "edit", edit, ...marksOf(read.worked) };
}

function changedKey(key: string, before: TaskState, after: TaskState): boolean {
  if (key === "tags" || key === "checklist") return before[key].join("\n") !== after[key].join("\n");
  const field = key as "title" | "description" | "priority" | "points" | "dueDate";
  return before[field] !== after[field];
}
