import { request } from "@/lib/admin/restClient";
import type { AssistantReply } from "@/lib/admin/assistant";
import type { TaskDeletion, TaskEdit } from "@/lib/admin/assistantEdit";
import type { ListAddProposal, ListDeletion, ListEditProposal } from "@/lib/admin/assistantLists";
import type { PostAddProposal, PostDeletion, PostEditProposal } from "@/lib/admin/assistantPosts";
import type { NoteAddProposal, NoteDeletion, NoteEditProposal } from "@/lib/admin/assistantNotes";
import type { SubscriptionAddProposal, SubscriptionDeletion, SubscriptionDraft, SubscriptionEditProposal } from "@/lib/admin/assistantSubscriptions";
import { SUBSCRIPTION_CURRENCIES, SUBSCRIPTION_FIELDS, SUBSCRIPTION_PERIODS, checkSubscription } from "@/lib/admin/subscriptions";
import { checkNote } from "@/lib/admin/notes";
import { LIST_ID_PATTERN } from "@/lib/admin/list";
import type { ProfileEditProposal } from "@/lib/admin/assistantProfile";
import { LIST_SECTIONS, parseSectionContent } from "@/lib/admin/assistantListSections";
import type { ListSection, SectionContent } from "@/lib/admin/assistantListSections";
import { TASK_REPEATS } from "@/lib/admin/taskRepeat";
import { TASK_PRIORITIES } from "@/lib/admin/tasks";
import {
  isBoolean,
  isNumber,
  isObject,
  isString,
  isStringList,
  isStringRecord,
  listOf,
  literal,
  nullable,
  oneOf,
  optionalStrings,
  shape,
  where,
  withField,
} from "@/lib/admin/wire";
import type { Guard } from "@/lib/admin/wire";

export class AssistantUnavailable extends Error {
  constructor() {
    super("The assistant could not be reached.");
    this.name = "AssistantUnavailable";
  }
}

export type AssistantClientReply =
  | AssistantReply
  | { kind: "edit"; edit: TaskEdit }
  | { kind: "delete"; deletion: TaskDeletion }
  | { kind: "list-add"; section: ListSection; proposal: ListAddProposal }
  | { kind: "list-edit"; section: ListSection; edit: ListEditProposal }
  | { kind: "list-delete"; section: ListSection; deletion: ListDeletion }
  | { kind: "profile-edit"; edit: ProfileEditProposal }
  | { kind: "post-add"; proposal: PostAddProposal }
  | { kind: "post-edit"; edit: PostEditProposal }
  | { kind: "post-delete"; deletion: PostDeletion }
  | { kind: "note-add"; proposal: NoteAddProposal }
  | { kind: "note-edit"; edit: NoteEditProposal }
  | { kind: "note-delete"; deletion: NoteDeletion }
  | { kind: "sub-add"; proposal: SubscriptionAddProposal }
  | { kind: "sub-edit"; edit: SubscriptionEditProposal }
  | { kind: "sub-delete"; deletion: SubscriptionDeletion };

export type AssistantStore = { send(instruction: string): Promise<AssistantClientReply> };

const MESSAGE_LIMIT = 1500;

type Kind = AssistantClientReply["kind"];
type Reply<K extends Kind> = Extract<AssistantClientReply, { kind: K }>;

// A reply's own text, a note or nothing.
const optionalText = nullable(isString);

// ---- Tasks

const proposalTag = shape({ name: isString, isNew: isBoolean });

const taskProposal = shape({
  title: isString,
  description: isString,
  priority: nullable(oneOf(TASK_PRIORITIES)),
  points: nullable(isNumber),
  dueDate: nullable(isString),
  tags: listOf(proposalTag),
  checklist: isStringList,
});

const linkRow = shape({ kind: oneOf(["note", "post"]), targetId: isString, title: isString });

const CORE_GUARDS = {
  title: isString,
  description: isString,
  priority: oneOf(TASK_PRIORITIES),
  dueDate: nullable(isString),
  points: nullable(isNumber),
  columnId: isString,
  finishedOn: nullable(isString),
};

const taskCore = shape(CORE_GUARDS);

const taskState = shape({
  ...CORE_GUARDS,
  tags: isStringList,
  checklist: isStringList,
  sprint: nullable(isString),
  repeats: oneOf(TASK_REPEATS),
  links: listOf(linkRow),
});

const taskEdit = shape({ taskId: isString, before: taskState, after: taskState, newTags: isStringList, addLinks: listOf(linkRow) });

const taskDeletion = shape({ taskId: isString, before: taskCore, columnName: isString });

// ---- List sections: what a section's content must look like depends on the reply's own section.

function sectionContent(section: ListSection): Guard<SectionContent> {
  return (value): value is SectionContent => parseSectionContent(section, value) !== null;
}

const duplicates = where(listOf(isString), (list) => list.length <= 20);

function listAdd(section: ListSection) {
  return shape({
    kind: literal("list-add"),
    section: literal(section),
    proposal: shape({ content: sectionContent(section), problems: isStringRecord, duplicates, note: optionalText }),
  });
}

function listEdit(section: ListSection) {
  return shape({
    kind: literal("list-edit"),
    section: literal(section),
    edit: shape({
      entryId: isString,
      before: sectionContent(section),
      after: sectionContent(section),
      problems: isStringRecord,
      duplicates,
      note: optionalText,
    }),
  });
}

function listDelete(section: ListSection) {
  return shape({
    kind: literal("list-delete"),
    section: literal(section),
    deletion: shape({ entryId: isString, before: sectionContent(section) }),
  });
}

const sectionOf = oneOf(LIST_SECTIONS);

// ---- Profile

const profile = shape({
  name: isString,
  headline: isString,
  about: isStringList,
  photo: isString,
  email: isString,
  resumeLink: isString,
  socialLinks: listOf(shape({ label: isString, url: isString })),
});

const profileEdit = shape({ before: profile, after: profile, note: optionalText });

// ---- Blog posts

const POST_ENTRY_ID = /^[a-z0-9-]+$/;
const postEntryId = where(isString, (id) => POST_ENTRY_ID.test(id));
const postProblems = optionalStrings(["title", "excerpt", "date", "slug", "body"]);

const postContent = shape({
  title: isString,
  excerpt: isString,
  date: isString,
  slug: isString,
  tags: isString,
  coverImage: isString,
  coverAlt: isString,
  body: isString,
  featured: isBoolean,
  status: oneOf(["Draft", "Published"]),
});

// ---- Study notes

// An entry id as the list routes hold it (notes and subscriptions).
const listEntryId = where(isString, (id) => LIST_ID_PATTERN.test(id));

const noteContent = shape({ title: isString, course: isString, text: isString });
const checkedNote = where(noteContent, (content) => checkNote(content).ok);

// ---- Subscriptions

const subValues = where(
  shape({
    name: isString,
    price: isNumber,
    currency: oneOf(SUBSCRIPTION_CURRENCIES),
    period: oneOf(SUBSCRIPTION_PERIODS),
    day: isNumber,
    month: nullable(isNumber),
  }),
  (values) => checkSubscription(values).ok,
);

const subDraft = shape({
  name: isString,
  price: nullable(isNumber),
  currency: nullable(isString),
  period: nullable(isString),
  day: nullable(isNumber),
  month: nullable(isNumber),
});

const subProblems = optionalStrings(SUBSCRIPTION_FIELDS);

function subRejected(draft: SubscriptionDraft): string[] {
  const checked = checkSubscription({
    name: draft.name,
    price: draft.price,
    currency: draft.currency ?? "",
    period: draft.period ?? "",
    day: draft.day ?? Number.NaN,
    month: draft.month,
  });
  return checked.ok ? [] : Object.keys(checked.problems);
}

// The problems a draft shows are exactly the fields that fail the subscription rules.
function problemsMatch(problems: object, draft: SubscriptionDraft): boolean {
  const keys = Object.keys(problems).sort();
  const expected = subRejected(draft).sort();
  return keys.length === expected.length && keys.every((key, index) => key === expected[index]);
}

// ---- The reply of each kind

const messageReply = shape({
  kind: literal("message"),
  reason: oneOf(["cannot", "unclear", "rule", "ambiguous", "not-found", "nothing"]),
  text: where(isString, (text) => text.length <= MESSAGE_LIMIT),
});

// Runs a shape check and hands the value back typed, or null.
function checked<T>(guard: Guard<T>): (body: unknown) => T | null {
  return (body) => (guard(body) ? body : null);
}

// One check for each kind of reply; a kind added to the union without an entry is a type error.
const REPLY_CHECKS: { [K in Kind]: (body: unknown) => Reply<K> | null } = {
  proposal: checked(shape({ kind: literal("proposal"), proposal: taskProposal, more: isBoolean })),
  message: checked(messageReply),
  edit: checked(shape({ kind: literal("edit"), edit: taskEdit })),
  delete: checked(shape({ kind: literal("delete"), deletion: taskDeletion })),
  "list-add": checked(withField("section", sectionOf, listAdd)),
  "list-edit": checked(withField("section", sectionOf, listEdit)),
  "list-delete": checked(withField("section", sectionOf, listDelete)),
  "profile-edit": checked(shape({ kind: literal("profile-edit"), edit: profileEdit })),
  "post-add": checked(
    shape({
      kind: literal("post-add"),
      proposal: shape({
        content: where(postContent, (content) => content.status === "Draft"),
        problems: postProblems,
        note: optionalText,
      }),
    }),
  ),
  "post-edit": checked(
    shape({
      kind: literal("post-edit"),
      edit: shape({ entryId: postEntryId, before: postContent, after: postContent, problems: postProblems, note: optionalText }),
    }),
  ),
  "post-delete": checked(
    shape({ kind: literal("post-delete"), deletion: shape({ entryId: postEntryId, before: postContent }) }),
  ),
  "note-add": checked(
    shape({
      kind: literal("note-add"),
      proposal: shape({ content: checkedNote, duplicate: isBoolean, note: optionalText }),
    }),
  ),
  "note-edit": checked(
    shape({
      kind: literal("note-edit"),
      edit: shape({ entryId: listEntryId, before: noteContent, after: checkedNote, note: optionalText }),
    }),
  ),
  "note-delete": checked(
    shape({ kind: literal("note-delete"), deletion: shape({ entryId: listEntryId, before: noteContent }) }),
  ),
  "sub-add": checked(
    shape({
      kind: literal("sub-add"),
      proposal: where(
        shape({ content: subDraft, problems: subProblems, duplicate: isBoolean, note: optionalText }),
        (proposal) => problemsMatch(proposal.problems, proposal.content),
      ),
    }),
  ),
  "sub-edit": checked(
    shape({
      kind: literal("sub-edit"),
      edit: where(
        shape({ entryId: listEntryId, before: subValues, after: subDraft, problems: subProblems, note: optionalText }),
        (edit) => problemsMatch(edit.problems, edit.after),
      ),
    }),
  ),
  "sub-delete": checked(
    shape({ kind: literal("sub-delete"), deletion: shape({ entryId: listEntryId, before: subValues }) }),
  ),
};

function isKind(kind: string): kind is Kind {
  return Object.hasOwn(REPLY_CHECKS, kind);
}

function readReply(body: unknown): AssistantClientReply {
  if (isObject(body)) {
    const kind = body.kind;
    if (typeof kind === "string" && isKind(kind)) {
      const reply = REPLY_CHECKS[kind](body);
      if (reply !== null) return reply;
    }
  }
  throw new AssistantUnavailable();
}

export function createHttpAssistantStore(url: string = "/api/admin/assistant/"): AssistantStore {
  return {
    async send(instruction) {
      let reply;
      try {
        reply = await request(url, "POST", { instruction });
      } catch {
        throw new AssistantUnavailable();
      }
      if (reply.status !== 200) throw new AssistantUnavailable();
      return readReply(reply.body);
    },
  };
}
