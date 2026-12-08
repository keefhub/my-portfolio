import { isTagColour, type TagColour, type TagNameProblem, type TaskTag, type TaskTagLink } from "@/lib/admin/taskTags";
import { hasOnlyKeys, isObject, requestFailure } from "@/lib/admin/wire";

export class TaskTagRejected extends Error {
  readonly problem: TagNameProblem;
  constructor(problem: TagNameProblem) {
    super(problem);
    this.name = "TaskTagRejected";
    this.problem = problem;
  }
}

export type TaskTagsStore = {
  list(): Promise<{ tags: TaskTag[]; links: TaskTagLink[] }>;
  add(name: string, colour: TagColour): Promise<TaskTag>;
  change(id: string, name: string, colour: TagColour): Promise<TaskTag>;
  remove(id: string): Promise<void>;
  setForTask(taskId: string, tagIds: string[]): Promise<string[]>;
};

const DEFAULT_URL = "/api/admin/tasks/tags/";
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

function readTag(value: unknown): TaskTag {
  if (!isObject(value) || !hasOnlyKeys(value, ["id", "name", "colour"])) throw requestFailure();
  const { id, name, colour } = value;
  if (typeof id !== "string" || typeof name !== "string" || !isTagColour(colour)) throw requestFailure();
  return { id, name, colour };
}

function readLink(value: unknown): TaskTagLink {
  if (!isObject(value) || !hasOnlyKeys(value, ["taskId", "tagId"])) throw requestFailure();
  const { taskId, tagId } = value;
  if (typeof taskId !== "string" || typeof tagId !== "string") throw requestFailure();
  return { taskId, tagId };
}

const REJECTIONS: readonly string[] = ["name-required", "name-too-long", "name-bad-character"];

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
  if (response.status === 409 && error === "duplicate") throw new TaskTagRejected("duplicate");
  if (response.status === 400 && typeof error === "string" && REJECTIONS.includes(error)) {
    throw new TaskTagRejected(error as TagNameProblem);
  }
}

async function readOne(response: Response): Promise<TaskTag> {
  await readRejection(response);
  if (response.status !== 200) throw requestFailure();
  const body = await readJson(response);
  if (!isObject(body) || !hasOnlyKeys(body, ["tag"])) throw requestFailure();
  return readTag(body.tag);
}

export function createHttpTaskTagsStore(url: string = DEFAULT_URL): TaskTagsStore {
  return {
    async list() {
      const response = await send(url, "GET");
      if (response.status !== 200) throw requestFailure();
      const body = await readJson(response);
      if (
        !isObject(body) ||
        !hasOnlyKeys(body, ["tags", "links"]) ||
        !Array.isArray(body.tags) ||
        !Array.isArray(body.links)
      ) {
        throw requestFailure();
      }
      return { tags: (body.tags as unknown[]).map(readTag), links: (body.links as unknown[]).map(readLink) };
    },
    async add(name, colour) {
      return readOne(await send(url, "POST", { name, colour }));
    },
    async change(id, name, colour) {
      return readOne(await send(url + "?id=" + encodeURIComponent(id), "PUT", { name, colour }));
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
    async setForTask(taskId, tagIds) {
      const response = await send(url + "?taskId=" + encodeURIComponent(taskId), "PATCH", { tagIds });
      if (response.status !== 200) throw requestFailure();
      const body = await readJson(response);
      if (!isObject(body) || !hasOnlyKeys(body, ["tagIds"]) || !Array.isArray(body.tagIds)) throw requestFailure();
      const ids = body.tagIds as unknown[];
      if (!ids.every((id) => typeof id === "string")) throw requestFailure();
      return ids as string[];
    },
  };
}
