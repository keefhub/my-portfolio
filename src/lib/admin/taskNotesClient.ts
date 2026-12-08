import type { NoteProblem, TaskNote } from "@/lib/admin/taskNotes";
import { hasOnlyKeys, isObject, requestFailure } from "@/lib/admin/wire";

export class TaskNotesRejected extends Error {
  readonly problem: NoteProblem;
  constructor(problem: NoteProblem) {
    super(problem);
    this.name = "TaskNotesRejected";
    this.problem = problem;
  }
}

export type TaskNotesStore = {
  list(): Promise<TaskNote[]>;
  add(taskId: string, text: string): Promise<TaskNote>;
  changeText(id: string, text: string): Promise<TaskNote>;
  remove(id: string): Promise<void>;
};

const DEFAULT_URL = "/api/admin/tasks/notes/";
const TIMEOUT_MS = 10000;
const DAY_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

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

function readNote(value: unknown): TaskNote {
  if (!isObject(value) || !hasOnlyKeys(value, ["id", "taskId", "text", "date", "edited"])) throw requestFailure();
  const { id, taskId, text, date, edited } = value;
  if (
    typeof id !== "string" ||
    typeof taskId !== "string" ||
    typeof text !== "string" ||
    typeof date !== "string" ||
    !DAY_PATTERN.test(date) ||
    typeof edited !== "boolean"
  ) {
    throw requestFailure();
  }
  return { id, taskId, text, date, edited };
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
  if (response.status === 409 && error === "too-many") throw new TaskNotesRejected("too-many");
  if (response.status === 400 && typeof error === "string" && TEXT_REJECTIONS.includes(error)) {
    throw new TaskNotesRejected(error as NoteProblem);
  }
}

async function readOne(response: Response): Promise<TaskNote> {
  await readRejection(response);
  if (response.status !== 200) throw requestFailure();
  const body = await readJson(response);
  if (!isObject(body) || !hasOnlyKeys(body, ["note"])) throw requestFailure();
  return readNote(body.note);
}

export function createHttpTaskNotesStore(url: string = DEFAULT_URL): TaskNotesStore {
  const noteUrl = (id: string): string => url + "?id=" + encodeURIComponent(id);
  return {
    async list() {
      const response = await send(url, "GET");
      if (response.status !== 200) throw requestFailure();
      const body = await readJson(response);
      if (!isObject(body) || !hasOnlyKeys(body, ["notes"]) || !Array.isArray(body.notes)) throw requestFailure();
      return (body.notes as unknown[]).map(readNote);
    },
    async add(taskId, text) {
      return readOne(await send(url, "POST", { taskId, text }));
    },
    async changeText(id, text) {
      return readOne(await send(noteUrl(id), "PUT", { text }));
    },
    async remove(id) {
      const response = await send(noteUrl(id), "DELETE");
      if (response.status !== 200 && response.status !== 404) throw requestFailure();
      const body = await readJson(response);
      if (!isObject(body) || !hasOnlyKeys(body, [response.status === 200 ? "deleted" : "error"])) {
        throw requestFailure();
      }
      if (response.status === 200 ? body.deleted !== true : body.error !== "not-found") throw requestFailure();
    },
  };
}
