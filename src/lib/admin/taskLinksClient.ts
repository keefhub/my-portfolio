import { isLinkKind, type LinkChoice, type LinkProblem, type TaskLink } from "@/lib/admin/taskLinks";
import { readDeleteReply, readEnvelope, readList, rejectIfRefused, Rejected, request } from "@/lib/admin/restClient";
import { hasOnlyKeys, isObject, requestFailure } from "@/lib/admin/wire";

export class TaskLinksRejected extends Rejected<LinkProblem> {
  constructor(problem: LinkProblem) {
    super(problem, "TaskLinksRejected");
  }
}

export type TaskLinksStore = {
  list(): Promise<TaskLink[]>;
  choices(): Promise<LinkChoice[]>;
  add(taskId: string, choice: LinkChoice): Promise<TaskLink>;
  remove(id: string): Promise<void>;
};

const DEFAULT_URL = "/api/admin/tasks/links/";

function readLink(value: unknown): TaskLink {
  if (!isObject(value) || !hasOnlyKeys(value, ["id", "taskId", "kind", "targetId", "title", "available"])) {
    throw requestFailure();
  }
  const { id, taskId, kind, targetId, title, available } = value;
  if (
    typeof id !== "string" ||
    typeof taskId !== "string" ||
    !isLinkKind(kind) ||
    typeof targetId !== "string" ||
    typeof title !== "string" ||
    typeof available !== "boolean"
  ) {
    throw requestFailure();
  }
  return { id, taskId, kind, targetId, title, available };
}

function readChoice(value: unknown): LinkChoice {
  if (!isObject(value) || !hasOnlyKeys(value, ["kind", "targetId", "title"])) throw requestFailure();
  const { kind, targetId, title } = value;
  if (!isLinkKind(kind) || typeof targetId !== "string" || typeof title !== "string") throw requestFailure();
  return { kind, targetId, title };
}

export function createHttpTaskLinksStore(url: string = DEFAULT_URL): TaskLinksStore {
  return {
    async list() {
      const { status, body } = await request(url, "GET");
      if (status !== 200) throw requestFailure();
      return readEnvelope(body, "links", (value) => readList(value, readLink));
    },
    async choices() {
      const { status, body } = await request(url + "?choices=1", "GET");
      if (status !== 200) throw requestFailure();
      return readEnvelope(body, "choices", (value) => readList(value, readChoice));
    },
    async add(taskId, choice) {
      const reply = await request(url, "POST", { taskId, kind: choice.kind, targetId: choice.targetId });
      rejectIfRefused<LinkProblem>(reply, { 409: ["duplicate", "too-many"] }, (p) => new TaskLinksRejected(p));
      if (reply.status !== 200) throw requestFailure();
      return readEnvelope(reply.body, "link", readLink);
    },
    async remove(id) {
      const { status, body } = await request(url + "?id=" + encodeURIComponent(id), "DELETE");
      readDeleteReply(status, body);
    },
  };
}
