import { request } from "@/lib/admin/restClient";
import type { AssistantReply, ProposalTag, TaskProposal } from "@/lib/admin/assistant";
import type { LinkRow, TaskCore, TaskDeletion, TaskEdit, TaskState } from "@/lib/admin/assistantEdit";
import type { CertAddProposal, CertDeletion, CertEditProposal, CertProblems } from "@/lib/admin/assistantCert";
import type { ListAddProposal, ListDeletion, ListEditProposal } from "@/lib/admin/assistantLists";
import type { ProfileEditProposal } from "@/lib/admin/assistantProfile";
import type { ProfileContent } from "@/lib/admin/profile";
import { parseSectionContent } from "@/lib/admin/assistantListSections";
import type { ListSection } from "@/lib/admin/assistantListSections";
import type { CertificationContent as CertContent } from "@/lib/admin/certifications";
import { TASK_REPEATS } from "@/lib/admin/taskRepeat";
import { TASK_PRIORITIES } from "@/lib/admin/tasks";
import { hasOnlyKeys, isObject } from "@/lib/admin/wire";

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
  | { kind: "profile-edit"; edit: ProfileEditProposal };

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

function isStringArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((item) => typeof item === "string");
}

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
    isStringArray(value.tags) &&
    isStringArray(value.checklist) &&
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
    isStringArray(value.newTags) &&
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

function readReply(body: unknown): AssistantClientReply {
  const listReply = readListReply(body);
  if (listReply !== null) return listReply;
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
