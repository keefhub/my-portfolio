import { CHECKLIST_TEXT_PROBLEMS, type ChecklistItem, type ChecklistProblem } from "@/lib/admin/taskChecklist";
import { readDeleteReply, readEnvelope, readList, rejectIfRefused, Rejected, request, type Reply } from "@/lib/admin/restClient";
import { hasOnlyKeys, isObject, requestFailure } from "@/lib/admin/wire";

export class TaskChecklistRejected extends Rejected<ChecklistProblem> {
  constructor(problem: ChecklistProblem) {
    super(problem, "TaskChecklistRejected");
  }
}

export type TaskChecklistStore = {
  list(): Promise<ChecklistItem[]>;
  add(taskId: string, text: string): Promise<ChecklistItem>;
  changeText(id: string, text: string): Promise<ChecklistItem>;
  setDone(id: string, done: boolean): Promise<ChecklistItem>;
  remove(id: string): Promise<void>;
};

const DEFAULT_URL = "/api/admin/tasks/checklist/";

function readItem(value: unknown): ChecklistItem {
  if (!isObject(value) || !hasOnlyKeys(value, ["id", "taskId", "text", "done"])) throw requestFailure();
  const { id, taskId, text, done } = value;
  if (typeof id !== "string" || typeof taskId !== "string" || typeof text !== "string" || typeof done !== "boolean") {
    throw requestFailure();
  }
  return { id, taskId, text, done };
}

function readOne(reply: Reply): ChecklistItem {
  rejectIfRefused<ChecklistProblem>(
    reply,
    { 400: CHECKLIST_TEXT_PROBLEMS, 409: ["too-many"] },
    (p) => new TaskChecklistRejected(p),
  );
  if (reply.status !== 200) throw requestFailure();
  return readEnvelope(reply.body, "item", readItem);
}

export function createHttpTaskChecklistStore(url: string = DEFAULT_URL): TaskChecklistStore {
  const itemUrl = (id: string): string => url + "?id=" + encodeURIComponent(id);
  return {
    async list() {
      const { status, body } = await request(url, "GET");
      if (status !== 200) throw requestFailure();
      return readEnvelope(body, "items", (value) => readList(value, readItem));
    },
    async add(taskId, text) {
      return readOne(await request(url, "POST", { taskId, text }));
    },
    async changeText(id, text) {
      return readOne(await request(itemUrl(id), "PUT", { text }));
    },
    async setDone(id, done) {
      return readOne(await request(itemUrl(id), "PATCH", { done }));
    },
    async remove(id) {
      const { status, body } = await request(itemUrl(id), "DELETE");
      readDeleteReply(status, body);
    },
  };
}
