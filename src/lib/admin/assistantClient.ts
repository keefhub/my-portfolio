import { request } from "@/lib/admin/restClient";
import type { AssistantReply, ProposalTag, TaskProposal } from "@/lib/admin/assistant";
import { TASK_PRIORITIES } from "@/lib/admin/tasks";
import { hasOnlyKeys, isObject } from "@/lib/admin/wire";

export class AssistantUnavailable extends Error {
  constructor() {
    super("The assistant could not be reached.");
    this.name = "AssistantUnavailable";
  }
}

export type AssistantStore = { send(instruction: string): Promise<AssistantReply> };

const MESSAGE_LIMIT = 400;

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

function readReply(body: unknown): AssistantReply {
  if (isObject(body) && body.kind === "proposal" && hasOnlyKeys(body, ["kind", "proposal", "more"])) {
    if (isProposal(body.proposal) && typeof body.more === "boolean") {
      return { kind: "proposal", proposal: body.proposal, more: body.more };
    }
  }
  if (isObject(body) && body.kind === "message" && hasOnlyKeys(body, ["kind", "reason", "text"])) {
    const { reason, text } = body;
    if ((reason === "cannot" || reason === "unclear" || reason === "rule") && typeof text === "string" && text.length <= MESSAGE_LIMIT) {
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
