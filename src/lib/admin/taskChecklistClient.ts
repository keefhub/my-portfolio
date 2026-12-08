import type { ChecklistItem, ChecklistProblem } from "@/lib/admin/taskChecklist";
import { hasOnlyKeys, isObject, requestFailure } from "@/lib/admin/wire";

export class TaskChecklistRejected extends Error {
  readonly problem: ChecklistProblem;
  constructor(problem: ChecklistProblem) {
    super(problem);
    this.name = "TaskChecklistRejected";
    this.problem = problem;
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
const TIMEOUT_MS = 10000;

async function send(url: string, method: string, body?: unknown): Promise<Response> {
  const init: RequestInit = { method, cache: "no-store", signal: AbortSignal.timeout(TIMEOUT_MS) };
  if (body !== undefined) {
    init.headers = { "content-type": "application/json" };
    init.body = JSON.stringify(body);
  }
  try {
    return await fetch(url, init);
  } catch {
    throw requestFailure();
  }
}

async function readJson(response: Response): Promise<unknown> {
  try {
    return (await response.json()) as unknown;
  } catch {
    throw requestFailure();
  }
}

function readItem(value: unknown): ChecklistItem {
  if (!isObject(value) || !hasOnlyKeys(value, ["id", "taskId", "text", "done"])) throw requestFailure();
  const { id, taskId, text, done } = value;
  if (typeof id !== "string" || typeof taskId !== "string" || typeof text !== "string" || typeof done !== "boolean") {
    throw requestFailure();
  }
  return { id, taskId, text, done };
}

const TEXT_REJECTIONS: readonly string[] = ["text-required", "text-too-long", "text-bad-character"];

async function readRejection(response: Response): Promise<void> {
  if (response.status !== 400 && response.status !== 409) return;
  let body: unknown;
  try {
    body = (await response.clone().json()) as unknown;
  } catch {
    return;
  }
  if (!isObject(body) || !hasOnlyKeys(body, ["error"])) return;
  const error = body.error;
  if (response.status === 409 && error === "too-many") throw new TaskChecklistRejected("too-many");
  if (response.status === 400 && typeof error === "string" && TEXT_REJECTIONS.includes(error)) {
    throw new TaskChecklistRejected(error as ChecklistProblem);
  }
}

async function readOne(response: Response): Promise<ChecklistItem> {
  await readRejection(response);
  if (response.status !== 200) throw requestFailure();
  const body = await readJson(response);
  if (!isObject(body) || !hasOnlyKeys(body, ["item"])) throw requestFailure();
  return readItem(body.item);
}

export function createHttpTaskChecklistStore(url: string = DEFAULT_URL): TaskChecklistStore {
  const itemUrl = (id: string): string => url + "?id=" + encodeURIComponent(id);
  return {
    async list() {
      const response = await send(url, "GET");
      if (response.status !== 200) throw requestFailure();
      const body = await readJson(response);
      if (!isObject(body) || !hasOnlyKeys(body, ["items"]) || !Array.isArray(body.items)) throw requestFailure();
      return (body.items as unknown[]).map(readItem);
    },
    async add(taskId, text) {
      return readOne(await send(url, "POST", { taskId, text }));
    },
    async changeText(id, text) {
      return readOne(await send(itemUrl(id), "PUT", { text }));
    },
    async setDone(id, done) {
      return readOne(await send(itemUrl(id), "PATCH", { done }));
    },
    async remove(id) {
      const response = await send(itemUrl(id), "DELETE");
      if (response.status !== 200 && response.status !== 404) throw requestFailure();
      const body = await readJson(response);
      if (!isObject(body) || !hasOnlyKeys(body, [response.status === 200 ? "deleted" : "error"])) {
        throw requestFailure();
      }
      if (response.status === 200 ? body.deleted !== true : body.error !== "not-found") throw requestFailure();
    },
  };
}
