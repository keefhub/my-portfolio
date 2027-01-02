import { TURN_HEADER, decodeTurn } from "@/lib/admin/assistantThread";
import type { AssistantTurn } from "@/lib/admin/assistantThread";
import { MESSAGE_REASONS } from "@/lib/admin/assistant";
import type { AssistantReply } from "@/lib/admin/assistant";
import type { TaskDeletion, TaskEdit } from "@/lib/admin/assistantTaskState";
import type { ListAddProposal, ListDeletion, ListEditProposal } from "@/lib/admin/assistantLists";
import type { PostAddProposal, PostDeletion, PostEditProposal } from "@/lib/admin/assistantPosts";
import type { NoteAddProposal, NoteDeletion, NoteEditProposal } from "@/lib/admin/assistantNotes";
import { checkNote } from "@/lib/admin/notes";
import type { ProfileEditProposal } from "@/lib/admin/assistantProfile";
import type { IncomeEditProposal, SpendEditProposal } from "@/lib/admin/assistantMoney";
import { SUBSCRIPTION_CURRENCIES } from "@/lib/admin/subscriptions";
import { LIST_SECTIONS, sectionOf as descriptorOf } from "@/lib/admin/assistantListSections";
import type { ListSection, SectionContent } from "@/lib/admin/assistantListSections";
import { taskDeletion, taskEdit, taskProposal } from "@/lib/admin/assistantTaskWire";
import {
  isBoolean,
  isNumber,
  isObject,
  isString,
  isStringList,
  isStringRecord,
  listEntryId,
  listOf,
  literal,
  nullable,
  oneOf,
  optionalStrings,
  shape,
  shapeWith,
  where,
  withField,
} from "@/lib/admin/wire";
import type { Guard } from "@/lib/admin/wire";
import { isSuggestedKeys } from "@/lib/admin/assistantSuggest";
import { isReplyMarks } from "@/lib/admin/assistantWorkedOut";
import type { ReplyMarks } from "@/lib/admin/assistantWorkedOut";

export class AssistantUnavailable extends Error {
  constructor() {
    super("The assistant could not be reached.");
    this.name = "AssistantUnavailable";
  }
}

// Every reply but a message is a proposal, which may carry the marks of the values worked out from the owner's words.
type WithMarks<R> = R extends { kind: "message" } ? R : R & { marks?: ReplyMarks };

export type AssistantClientReply = WithMarks<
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
  | { kind: "income-set"; edit: IncomeEditProposal }
  | { kind: "spend-set"; edit: SpendEditProposal }
>;

export type AssistantClientAnswer = { reply: AssistantClientReply; turn: string };

export type AssistantStore = {
  send(instruction: string, turns: readonly AssistantTurn[]): Promise<AssistantClientAnswer>;
};

const MESSAGE_LIMIT = 1500;

type Kind = AssistantClientReply["kind"];
type Reply<K extends Kind> = Extract<AssistantClientReply, { kind: K }>;

// A reply's own text, a note or nothing.
const optionalText = nullable(isString);

// ---- List sections: what a section's content must look like depends on the reply's own section.

function sectionContent(section: ListSection): Guard<SectionContent> {
  return (value): value is SectionContent => descriptorOf(section).parse(value) !== null;
}

const duplicates = where(listOf(isString), (list) => list.length <= 20);

function problemsFit(section: ListSection, content: SectionContent, problems: Record<string, string>): boolean {
  return descriptorOf(section).rules.acceptsProblems(problems, content);
}

function storedFits(section: ListSection, content: SectionContent): boolean {
  return descriptorOf(section).rules.acceptsStored(content);
}

// The entry id of a reply, as the section's own rule reads it.
function entryIdOf(section: ListSection): Guard<string> {
  return descriptorOf(section).rules.entryId;
}

// The marks of a proposal: the keys the owner did not state, left out when the reply carries none.
const marks = { suggested: isSuggestedKeys };

function listAdd(section: ListSection) {
  return shape({
    kind: literal("list-add"),
    section: literal(section),
    proposal: where(
      shapeWith({ content: sectionContent(section), problems: isStringRecord, duplicates, note: optionalText }, marks),
      (proposal) => problemsFit(section, proposal.content, proposal.problems),
    ),
  });
}

function listEdit(section: ListSection) {
  return shape({
    kind: literal("list-edit"),
    section: literal(section),
    edit: where(
      shape({
        entryId: entryIdOf(section),
        before: sectionContent(section),
        after: sectionContent(section),
        problems: isStringRecord,
        duplicates,
        note: optionalText,
      }),
      (edit) => storedFits(section, edit.before) && problemsFit(section, edit.after, edit.problems),
    ),
  });
}

function listDelete(section: ListSection) {
  return shape({
    kind: literal("list-delete"),
    section: literal(section),
    deletion: where(
      shapeWith({ entryId: entryIdOf(section), before: sectionContent(section) }, { dependents: isStringList }),
      (deletion) => storedFits(section, deletion.before),
    ),
  });
}

const isListSection = oneOf(LIST_SECTIONS);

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

const profileEdit = shapeWith({ before: profile, after: profile, note: optionalText }, marks);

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

const draftContent = where(postContent, (content) => content.status === "Draft");

// ---- Study notes

const noteContent = shape({ title: isString, course: isString, text: isString });
const noteTopicRef = shape({ id: isString, title: isString });
const noteTopicRefWithCourse = shape({ id: isString, title: isString, course: isString });
const checkedNote = where(noteContent, (content) => checkNote(content).ok);

// ---- The monthly income

const storedIncome = shape({ amount: isNumber, currency: oneOf(SUBSCRIPTION_CURRENCIES) });
const incomeEdit = shapeWith(
  {
    before: nullable(storedIncome),
    after: shape({ amount: isNumber, currency: isString }),
    problems: optionalStrings(["amount", "currency"]),
  },
  marks,
);

const spendEdit = shapeWith(
  {
    source: isString,
    sourceLabel: isString,
    month: isString,
    currency: oneOf(SUBSCRIPTION_CURRENCIES),
    before: nullable(isNumber),
    after: isNumber,
    problems: optionalStrings(["amount", "month"]),
  },
  marks,
);

// ---- The reply of each kind

const messageReply = shape({
  kind: literal("message"),
  reason: oneOf(MESSAGE_REASONS),
  text: where(isString, (text) => text.length <= MESSAGE_LIMIT),
});

// Runs a shape check and hands the value back typed, or null.
function guarded<T>(guard: Guard<T>): (body: unknown) => T | null {
  return (body) => (guard(body) ? body : null);
}

// One check for each kind of reply; a kind added to the union without an entry is a type error.
const REPLY_CHECKS: { [K in Kind]: (body: unknown) => Reply<K> | null } = {
  proposal: guarded(shape({ kind: literal("proposal"), proposal: taskProposal, more: isBoolean })),
  message: guarded(messageReply),
  edit: guarded(shape({ kind: literal("edit"), edit: taskEdit })),
  delete: guarded(shape({ kind: literal("delete"), deletion: taskDeletion })),
  "list-add": guarded(withField("section", isListSection, listAdd)),
  "list-edit": guarded(withField("section", isListSection, listEdit)),
  "list-delete": guarded(withField("section", isListSection, listDelete)),
  "profile-edit": guarded(shape({ kind: literal("profile-edit"), edit: profileEdit })),
  "post-add": guarded(
    shape({
      kind: literal("post-add"),
      proposal: shapeWith({ content: draftContent, problems: postProblems, note: optionalText }, marks),
    }),
  ),
  "post-edit": guarded(
    shape({
      kind: literal("post-edit"),
      edit: shapeWith({ entryId: postEntryId, before: postContent, after: postContent, problems: postProblems, note: optionalText }, marks),
    }),
  ),
  "post-delete": guarded(
    shape({ kind: literal("post-delete"), deletion: shape({ entryId: postEntryId, before: postContent }) }),
  ),
  "note-add": guarded(
    shape({
      kind: literal("note-add"),
      proposal: shapeWith(
        { content: checkedNote, duplicate: isBoolean, note: optionalText },
        { ...marks, mainTopic: noteTopicRefWithCourse, placement: oneOf(["sub-topic-limit"]) },
      ),
    }),
  ),
  "note-edit": guarded(
    shape({
      kind: literal("note-edit"),
      edit: shapeWith(
        { entryId: listEntryId, before: noteContent, after: checkedNote, note: optionalText },
        {
          move: shape({ before: nullable(noteTopicRef), after: noteTopicRef }),
          placement: oneOf(["has-sub-topics", "sub-topic-limit"]),
        },
      ),
    }),
  ),
  "note-delete": guarded(
    shape({
      kind: literal("note-delete"),
      deletion: shapeWith({ entryId: listEntryId, before: noteContent }, { subTopics: isNumber }),
    }),
  ),
  "income-set": guarded(shape({ kind: literal("income-set"), edit: incomeEdit })),
  "spend-set": guarded(shape({ kind: literal("spend-set"), edit: spendEdit })),
};

function isKind(kind: string): kind is Kind {
  return Object.hasOwn(REPLY_CHECKS, kind);
}

function readReply(body: unknown): AssistantClientReply {
  if (isObject(body)) {
    const kind = body.kind;
    if (typeof kind === "string" && isKind(kind)) {
      // The marks are checked apart, the same way for every kind of proposal; a message carries none.
      const { marks, ...rest } = body;
      const reply = REPLY_CHECKS[kind](kind === "message" ? body : rest);
      if (reply !== null) {
        if (reply.kind === "message" || marks === undefined) return reply;
        if (isReplyMarks(marks)) return { ...reply, marks };
      }
    }
  }
  throw new AssistantUnavailable();
}

export function createHttpAssistantStore(url: string = "/api/admin/assistant/"): AssistantStore {
  return {
    async send(instruction, turns) {
      let response: Response;
      try {
        response = await fetch(url, {
          method: "POST",
          cache: "no-store",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ instruction, turns }),
          signal: AbortSignal.timeout(10000),
        });
      } catch {
        throw new AssistantUnavailable();
      }
      if (response.status !== 200) throw new AssistantUnavailable();
      let body: unknown;
      try {
        body = await response.json();
      } catch {
        throw new AssistantUnavailable();
      }
      const turn = decodeTurn(response.headers.get(TURN_HEADER));
      if (turn === null) throw new AssistantUnavailable();
      return { reply: readReply(body), turn };
    },
  };
}
