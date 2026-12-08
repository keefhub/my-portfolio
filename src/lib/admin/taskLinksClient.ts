import { isLinkKind, type LinkChoice, type LinkProblem, type TaskLink } from "@/lib/admin/taskLinks";
import { hasOnlyKeys, isObject, requestFailure } from "@/lib/admin/wire";

export class TaskLinksRejected extends Error {
  readonly problem: LinkProblem;
  constructor(problem: LinkProblem) {
    super(problem);
    this.name = "TaskLinksRejected";
    this.problem = problem;
  }
}

export type TaskLinksStore = {
  list(): Promise<TaskLink[]>;
  choices(): Promise<LinkChoice[]>;
  add(taskId: string, choice: LinkChoice): Promise<TaskLink>;
  remove(id: string): Promise<void>;
};

const DEFAULT_URL = "/api/admin/tasks/links/";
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

async function readRejection(response: Response): Promise<void> {
  if (response.status !== 409) return;
  let body: unknown;
  try {
    body = (await response.clone().json()) as unknown;
  } catch {
    return;
  }
  if (!isObject(body) || !hasOnlyKeys(body, ["error"])) return;
  if (body.error === "duplicate" || body.error === "too-many") throw new TaskLinksRejected(body.error);
}

export function createHttpTaskLinksStore(url: string = DEFAULT_URL): TaskLinksStore {
  return {
    async list() {
      const response = await send(url, "GET");
      if (response.status !== 200) throw requestFailure();
      const body = await readJson(response);
      if (!isObject(body) || !hasOnlyKeys(body, ["links"]) || !Array.isArray(body.links)) throw requestFailure();
      return (body.links as unknown[]).map(readLink);
    },
    async choices() {
      const response = await send(url + "?choices=1", "GET");
      if (response.status !== 200) throw requestFailure();
      const body = await readJson(response);
      if (!isObject(body) || !hasOnlyKeys(body, ["choices"]) || !Array.isArray(body.choices)) throw requestFailure();
      return (body.choices as unknown[]).map(readChoice);
    },
    async add(taskId, choice) {
      const response = await send(url, "POST", { taskId, kind: choice.kind, targetId: choice.targetId });
      await readRejection(response);
      if (response.status !== 200) throw requestFailure();
      const body = await readJson(response);
      if (!isObject(body) || !hasOnlyKeys(body, ["link"])) throw requestFailure();
      return readLink(body.link);
    },
    async remove(id) {
      const response = await send(url + "?id=" + encodeURIComponent(id), "DELETE");
      if (response.status !== 200 && response.status !== 404) throw requestFailure();
      const body = await readJson(response);
      if (!isObject(body) || !hasOnlyKeys(body, [response.status === 200 ? "deleted" : "error"])) {
        throw requestFailure();
      }
      if (response.status === 200 ? body.deleted !== true : body.error !== "not-found") throw requestFailure();
    },
  };
}
