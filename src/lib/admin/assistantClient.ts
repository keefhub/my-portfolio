import { request } from "@/lib/admin/restClient";
import type { AssistantReply, ProposalTag, TaskProposal } from "@/lib/admin/assistant";
import type { LinkRow, TaskCore, TaskDeletion, TaskEdit, TaskState } from "@/lib/admin/assistantEdit";
import type { CertAddProposal, CertDeletion, CertEditProposal, CertProblems } from "@/lib/admin/assistantCert";
import type { ListAddProposal, ListDeletion, ListEditProposal } from "@/lib/admin/assistantLists";
import type { PostAddProposal, PostDeletion, PostEditProposal, PostProblems } from "@/lib/admin/assistantPosts";
import type { NoteAddProposal, NoteDeletion, NoteEditProposal } from "@/lib/admin/assistantNotes";
import type { SubscriptionAddProposal, SubscriptionDeletion, SubscriptionDraft, SubscriptionEditProposal } from "@/lib/admin/assistantSubscriptions";
import { SUBSCRIPTION_FIELDS, checkSubscription } from "@/lib/admin/subscriptions";
import { checkNote } from "@/lib/admin/notes";
import type { NoteContent } from "@/lib/admin/notes";
import { LIST_ID_PATTERN } from "@/lib/admin/list";
import type { ProfileEditProposal } from "@/lib/admin/assistantProfile";
import type { BlogPostContent } from "@/lib/admin/blogposts";
import type { ProfileContent } from "@/lib/admin/profile";
import { parseSectionContent } from "@/lib/admin/assistantListSections";
import type { ListSection } from "@/lib/admin/assistantListSections";
import type { CertificationContent as CertContent } from "@/lib/admin/certifications";
import { TASK_REPEATS } from "@/lib/admin/taskRepeat";
import { TASK_PRIORITIES } from "@/lib/admin/tasks";
import { hasOnlyKeys, isObject, isStringList } from "@/lib/admin/wire";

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
  | { kind: "cert-add"; proposal: CertAddProposal }
  | { kind: "cert-edit"; edit: CertEditProposal }
  | { kind: "cert-delete"; deletion: CertDeletion }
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

function isTag(value: unknown): value is ProposalTag {
  return isObject(value) && hasOnlyKeys(value, ["name", "isNew"]) && typeof value.name === "string" && typeof value.isNew === "boolean";
}

function isProposal(value: unknown): value is TaskProposal {
  if (!isObject(value) || !hasOnlyKeys(value, ["title", "description", "priority", "points", "dueDate", "tags", "checklist"])) return false;
  return (
    typeof value.title === "string" &&
    typeof value.description === "string" &&
    (value.priority === null || (typeof value.priority === "string" && (TASK_PRIORITIES as readonly string[]).includes(value.priority))) &&
    (value.points === null || typeof value.points === "number") &&
    (value.dueDate === null || typeof value.dueDate === "string") &&
    Array.isArray(value.tags) &&
    value.tags.every(isTag) &&
    Array.isArray(value.checklist) &&
    value.checklist.every((item) => typeof item === "string")
  );
}

const CORE_KEYS = ["title", "description", "priority", "dueDate", "points", "columnId", "finishedOn"];

function isLinkRow(value: unknown): value is LinkRow {
  return (
    isObject(value) &&
    hasOnlyKeys(value, ["kind", "targetId", "title"]) &&
    (value.kind === "note" || value.kind === "post") &&
    typeof value.targetId === "string" &&
    typeof value.title === "string"
  );
}

function isCore(value: unknown): value is TaskCore {
  return (
    isObject(value) &&
    hasOnlyKeys(value, CORE_KEYS) &&
    typeof value.title === "string" &&
    typeof value.description === "string" &&
    typeof value.priority === "string" &&
    (TASK_PRIORITIES as readonly string[]).includes(value.priority) &&
    (value.dueDate === null || typeof value.dueDate === "string") &&
    (value.points === null || typeof value.points === "number") &&
    typeof value.columnId === "string" &&
    (value.finishedOn === null || typeof value.finishedOn === "string")
  );
}

function isState(value: unknown): value is TaskState {
  return (
    isObject(value) &&
    hasOnlyKeys(value, [...CORE_KEYS, "tags", "checklist", "sprint", "repeats", "links"]) &&
    isCore({
      title: value.title,
      description: value.description,
      priority: value.priority,
      dueDate: value.dueDate,
      points: value.points,
      columnId: value.columnId,
      finishedOn: value.finishedOn,
    }) &&
    isStringList(value.tags) &&
    isStringList(value.checklist) &&
    (value.sprint === null || typeof value.sprint === "string") &&
    typeof value.repeats === "string" &&
    (TASK_REPEATS as readonly string[]).includes(value.repeats) &&
    Array.isArray(value.links) &&
    value.links.every(isLinkRow)
  );
}

function isEdit(value: unknown): value is TaskEdit {
  return (
    isObject(value) &&
    hasOnlyKeys(value, ["taskId", "before", "after", "newTags", "addLinks"]) &&
    typeof value.taskId === "string" &&
    isState(value.before) &&
    isState(value.after) &&
    isStringList(value.newTags) &&
    Array.isArray(value.addLinks) &&
    value.addLinks.every(isLinkRow)
  );
}

function isDeletion(value: unknown): value is TaskDeletion {
  return (
    isObject(value) &&
    hasOnlyKeys(value, ["taskId", "before", "columnName"]) &&
    typeof value.taskId === "string" &&
    isCore(value.before) &&
    typeof value.columnName === "string"
  );
}

function isCertContent(value: unknown): value is CertContent {
  return (
    isObject(value) &&
    hasOnlyKeys(value, ["name", "icon", "url"]) &&
    typeof value.name === "string" &&
    typeof value.icon === "string" &&
    typeof value.url === "string"
  );
}

function isCertProblems(value: unknown): value is CertProblems {
  return (
    isObject(value) &&
    Object.keys(value).every((key) => key === "name" || key === "icon" || key === "url") &&
    Object.values(value).every((item) => typeof item === "string")
  );
}

function isCertAdd(value: unknown): value is CertAddProposal {
  return (
    isObject(value) &&
    hasOnlyKeys(value, ["content", "problems", "duplicate", "note"]) &&
    isCertContent(value.content) &&
    isCertProblems(value.problems) &&
    typeof value.duplicate === "boolean" &&
    (value.note === null || typeof value.note === "string")
  );
}

function isCertEdit(value: unknown): value is CertEditProposal {
  return (
    isObject(value) &&
    hasOnlyKeys(value, ["entryId", "before", "after", "problems", "note"]) &&
    typeof value.entryId === "string" &&
    isCertContent(value.before) &&
    isCertContent(value.after) &&
    isCertProblems(value.problems) &&
    (value.note === null || typeof value.note === "string")
  );
}

function isCertDeletion(value: unknown): value is CertDeletion {
  return isObject(value) && hasOnlyKeys(value, ["entryId", "before"]) && typeof value.entryId === "string" && isCertContent(value.before);
}

const SECTIONS: readonly string[] = ["experience", "projects", "tech-stack"];

function isListProblems(value: unknown): value is Record<string, string> {
  return isObject(value) && Object.values(value).every((item) => typeof item === "string");
}

function isDuplicates(value: unknown): value is string[] {
  return Array.isArray(value) && value.length <= 20 && value.every((item) => typeof item === "string");
}

function isListAdd(section: ListSection, value: unknown): value is ListAddProposal {
  return (
    isObject(value) &&
    hasOnlyKeys(value, ["content", "problems", "duplicates", "note"]) &&
    parseSectionContent(section, value.content) !== null &&
    isListProblems(value.problems) &&
    isDuplicates(value.duplicates) &&
    (value.note === null || typeof value.note === "string")
  );
}

function isListEdit(section: ListSection, value: unknown): value is ListEditProposal {
  return (
    isObject(value) &&
    hasOnlyKeys(value, ["entryId", "before", "after", "problems", "duplicates", "note"]) &&
    typeof value.entryId === "string" &&
    parseSectionContent(section, value.before) !== null &&
    parseSectionContent(section, value.after) !== null &&
    isListProblems(value.problems) &&
    isDuplicates(value.duplicates) &&
    (value.note === null || typeof value.note === "string")
  );
}

function isListDeletion(section: ListSection, value: unknown): value is ListDeletion {
  return (
    isObject(value) &&
    hasOnlyKeys(value, ["entryId", "before"]) &&
    typeof value.entryId === "string" &&
    parseSectionContent(section, value.before) !== null
  );
}

function readListReply(body: unknown): AssistantClientReply | null {
  if (!isObject(body) || typeof body.section !== "string" || !SECTIONS.includes(body.section)) return null;
  const section = body.section as ListSection;
  if (body.kind === "list-add" && hasOnlyKeys(body, ["kind", "section", "proposal"]) && isListAdd(section, body.proposal)) {
    return { kind: "list-add", section, proposal: body.proposal };
  }
  if (body.kind === "list-edit" && hasOnlyKeys(body, ["kind", "section", "edit"]) && isListEdit(section, body.edit)) {
    return { kind: "list-edit", section, edit: body.edit };
  }
  if (body.kind === "list-delete" && hasOnlyKeys(body, ["kind", "section", "deletion"]) && isListDeletion(section, body.deletion)) {
    return { kind: "list-delete", section, deletion: body.deletion };
  }
  return null;
}

function isProfile(value: unknown): value is ProfileContent {
  return (
    isObject(value) &&
    hasOnlyKeys(value, ["name", "headline", "about", "photo", "email", "resumeLink", "socialLinks"]) &&
    typeof value.name === "string" &&
    typeof value.headline === "string" &&
    Array.isArray(value.about) &&
    value.about.every((paragraph) => typeof paragraph === "string") &&
    typeof value.photo === "string" &&
    typeof value.email === "string" &&
    typeof value.resumeLink === "string" &&
    Array.isArray(value.socialLinks) &&
    value.socialLinks.every(
      (link) => isObject(link) && hasOnlyKeys(link, ["label", "url"]) && typeof link.label === "string" && typeof link.url === "string",
    )
  );
}

function isProfileEdit(value: unknown): value is ProfileEditProposal {
  return (
    isObject(value) &&
    hasOnlyKeys(value, ["before", "after", "note"]) &&
    isProfile(value.before) &&
    isProfile(value.after) &&
    (value.note === null || typeof value.note === "string")
  );
}

const CONTENT_STRINGS = ["title", "excerpt", "date", "slug", "tags", "coverImage", "coverAlt", "body"];
const PROBLEM_KEYS = ["title", "excerpt", "date", "slug", "body"];
const ENTRY_ID = /^[a-z0-9-]+$/;

function isPostContent(value: unknown): value is BlogPostContent {
  return (
    isObject(value) &&
    hasOnlyKeys(value, [...CONTENT_STRINGS, "featured", "status"]) &&
    CONTENT_STRINGS.every((key) => typeof value[key] === "string") &&
    typeof value.featured === "boolean" &&
    (value.status === "Draft" || value.status === "Published")
  );
}

function isPostProblems(value: unknown): value is PostProblems {
  return isObject(value) && Object.keys(value).every((key) => PROBLEM_KEYS.includes(key)) && Object.values(value).every((item) => typeof item === "string");
}

function isOptionalText(value: unknown): boolean {
  return value === null || typeof value === "string";
}

function readPostReply(body: unknown): AssistantClientReply | null {
  if (!isObject(body)) return null;
  if (body.kind === "post-add" && hasOnlyKeys(body, ["kind", "proposal"])) {
    const proposal = body.proposal;
    if (
      isObject(proposal) &&
      hasOnlyKeys(proposal, ["content", "problems", "note"]) &&
      isPostContent(proposal.content) &&
      proposal.content.status === "Draft" &&
      isPostProblems(proposal.problems) &&
      isOptionalText(proposal.note)
    ) {
      return { kind: "post-add", proposal: proposal as PostAddProposal };
    }
    return null;
  }
  if (body.kind === "post-edit" && hasOnlyKeys(body, ["kind", "edit"])) {
    const edit = body.edit;
    if (
      isObject(edit) &&
      hasOnlyKeys(edit, ["entryId", "before", "after", "problems", "note"]) &&
      typeof edit.entryId === "string" &&
      ENTRY_ID.test(edit.entryId) &&
      isPostContent(edit.before) &&
      isPostContent(edit.after) &&
      isPostProblems(edit.problems) &&
      isOptionalText(edit.note)
    ) {
      return { kind: "post-edit", edit: edit as PostEditProposal };
    }
    return null;
  }
  if (body.kind === "post-delete" && hasOnlyKeys(body, ["kind", "deletion"])) {
    const deletion = body.deletion;
    if (
      isObject(deletion) &&
      hasOnlyKeys(deletion, ["entryId", "before"]) &&
      typeof deletion.entryId === "string" &&
      ENTRY_ID.test(deletion.entryId) &&
      isPostContent(deletion.before)
    ) {
      return { kind: "post-delete", deletion: deletion as PostDeletion };
    }
    return null;
  }
  return null;
}

function isNoteContent(value: unknown): value is NoteContent {
  return (
    isObject(value) &&
    hasOnlyKeys(value, ["title", "course", "text"]) &&
    typeof value.title === "string" &&
    typeof value.course === "string" &&
    typeof value.text === "string"
  );
}

// An entry id as the list routes hold it (notes and subscriptions).
function isEntryId(value: unknown): value is string {
  return typeof value === "string" && LIST_ID_PATTERN.test(value);
}

function readNoteReply(body: unknown): AssistantClientReply | null {
  if (!isObject(body)) return null;
  if (body.kind === "note-add" && hasOnlyKeys(body, ["kind", "proposal"])) {
    const proposal = body.proposal;
    if (
      isObject(proposal) &&
      hasOnlyKeys(proposal, ["content", "duplicate", "note"]) &&
      isNoteContent(proposal.content) &&
      checkNote(proposal.content).ok &&
      typeof proposal.duplicate === "boolean" &&
      isOptionalText(proposal.note)
    ) {
      return { kind: "note-add", proposal: proposal as NoteAddProposal };
    }
    return null;
  }
  if (body.kind === "note-edit" && hasOnlyKeys(body, ["kind", "edit"])) {
    const edit = body.edit;
    if (
      isObject(edit) &&
      hasOnlyKeys(edit, ["entryId", "before", "after", "note"]) &&
      isEntryId(edit.entryId) &&
      isNoteContent(edit.before) &&
      isNoteContent(edit.after) &&
      checkNote(edit.after).ok &&
      isOptionalText(edit.note)
    ) {
      return { kind: "note-edit", edit: edit as NoteEditProposal };
    }
    return null;
  }
  if (body.kind === "note-delete" && hasOnlyKeys(body, ["kind", "deletion"])) {
    const deletion = body.deletion;
    if (isObject(deletion) && hasOnlyKeys(deletion, ["entryId", "before"]) && isEntryId(deletion.entryId) && isNoteContent(deletion.before)) {
      return { kind: "note-delete", deletion: deletion as NoteDeletion };
    }
    return null;
  }
  return null;
}

function isSubValues(value: unknown): value is SubscriptionDeletion["before"] {
  return (
    isObject(value) &&
    hasOnlyKeys(value, [...SUBSCRIPTION_FIELDS]) &&
    typeof value.name === "string" &&
    typeof value.price === "number" &&
    typeof value.currency === "string" &&
    typeof value.period === "string" &&
    typeof value.day === "number" &&
    (value.month === null || typeof value.month === "number") &&
    checkSubscription({ name: value.name, price: value.price, currency: value.currency, period: value.period, day: value.day, month: value.month }).ok
  );
}

function isSubDraft(value: unknown): value is SubscriptionDraft {
  return (
    isObject(value) &&
    hasOnlyKeys(value, [...SUBSCRIPTION_FIELDS]) &&
    typeof value.name === "string" &&
    (value.price === null || typeof value.price === "number") &&
    (value.currency === null || typeof value.currency === "string") &&
    (value.period === null || typeof value.period === "string") &&
    (value.day === null || typeof value.day === "number") &&
    (value.month === null || typeof value.month === "number")
  );
}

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

function isSubProblemsOf(value: unknown, draft: SubscriptionDraft): boolean {
  if (!isObject(value) || !Object.values(value).every((item) => typeof item === "string")) return false;
  const keys = Object.keys(value).sort();
  const expected = subRejected(draft).sort();
  return keys.length === expected.length && keys.every((key, index) => key === expected[index]);
}

function readSubReply(body: unknown): AssistantClientReply | null {
  if (!isObject(body)) return null;
  if (body.kind === "sub-add" && hasOnlyKeys(body, ["kind", "proposal"])) {
    const p = body.proposal;
    if (
      isObject(p) &&
      hasOnlyKeys(p, ["content", "problems", "duplicate", "note"]) &&
      isSubDraft(p.content) &&
      isSubProblemsOf(p.problems, p.content) &&
      typeof p.duplicate === "boolean" &&
      isOptionalText(p.note)
    ) {
      return { kind: "sub-add", proposal: p as SubscriptionAddProposal };
    }
    return null;
  }
  if (body.kind === "sub-edit" && hasOnlyKeys(body, ["kind", "edit"])) {
    const e = body.edit;
    if (
      isObject(e) &&
      hasOnlyKeys(e, ["entryId", "before", "after", "problems", "note"]) &&
      isEntryId(e.entryId) &&
      isSubValues(e.before) &&
      isSubDraft(e.after) &&
      isSubProblemsOf(e.problems, e.after) &&
      isOptionalText(e.note)
    ) {
      return { kind: "sub-edit", edit: e as SubscriptionEditProposal };
    }
    return null;
  }
  if (body.kind === "sub-delete" && hasOnlyKeys(body, ["kind", "deletion"])) {
    const d = body.deletion;
    if (isObject(d) && hasOnlyKeys(d, ["entryId", "before"]) && isEntryId(d.entryId) && isSubValues(d.before)) {
      return { kind: "sub-delete", deletion: d as SubscriptionDeletion };
    }
    return null;
  }
  return null;
}

// Replies of the sections that have their own reader, found by the kind's prefix ("post-add" -> "post").
const SECTION_READERS: Record<string, (body: unknown) => AssistantClientReply | null> = {
  sub: readSubReply,
  note: readNoteReply,
  post: readPostReply,
  list: readListReply,
};

function readReply(body: unknown): AssistantClientReply {
  if (isObject(body) && typeof body.kind === "string") {
    const prefix = body.kind.split("-")[0];
    if (Object.hasOwn(SECTION_READERS, prefix)) {
      const sectionReply = SECTION_READERS[prefix](body);
      if (sectionReply !== null) return sectionReply;
    }
  }
  if (isObject(body) && body.kind === "profile-edit" && hasOnlyKeys(body, ["kind", "edit"]) && isProfileEdit(body.edit)) {
    return { kind: "profile-edit", edit: body.edit };
  }
  if (isObject(body) && body.kind === "edit" && hasOnlyKeys(body, ["kind", "edit"]) && isEdit(body.edit)) {
    return { kind: "edit", edit: body.edit };
  }
  if (isObject(body) && body.kind === "delete" && hasOnlyKeys(body, ["kind", "deletion"]) && isDeletion(body.deletion)) {
    return { kind: "delete", deletion: body.deletion };
  }
  if (isObject(body) && body.kind === "cert-add" && hasOnlyKeys(body, ["kind", "proposal"]) && isCertAdd(body.proposal)) {
    return { kind: "cert-add", proposal: body.proposal };
  }
  if (isObject(body) && body.kind === "cert-edit" && hasOnlyKeys(body, ["kind", "edit"]) && isCertEdit(body.edit)) {
    return { kind: "cert-edit", edit: body.edit };
  }
  if (isObject(body) && body.kind === "cert-delete" && hasOnlyKeys(body, ["kind", "deletion"]) && isCertDeletion(body.deletion)) {
    return { kind: "cert-delete", deletion: body.deletion };
  }
  if (isObject(body) && body.kind === "proposal" && hasOnlyKeys(body, ["kind", "proposal", "more"])) {
    if (isProposal(body.proposal) && typeof body.more === "boolean") {
      return { kind: "proposal", proposal: body.proposal, more: body.more };
    }
  }
  if (isObject(body) && body.kind === "message" && hasOnlyKeys(body, ["kind", "reason", "text"])) {
    const { reason, text } = body;
    if ((reason === "cannot" ||
        reason === "unclear" ||
        reason === "rule" ||
        reason === "ambiguous" ||
        reason === "not-found" ||
        reason === "nothing") && typeof text === "string" && text.length <= MESSAGE_LIMIT) {
      return { kind: "message", reason, text };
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
