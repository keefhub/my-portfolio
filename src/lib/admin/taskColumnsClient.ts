import { type ColumnNameProblem, type TaskColumn } from "@/lib/admin/taskColumns";
import { hasOnlyKeys, isObject, requestFailure } from "@/lib/admin/wire";

export class TaskColumnRejected extends Error {
  readonly problem: ColumnNameProblem;
  constructor(problem: ColumnNameProblem) {
    super(problem);
    this.name = "TaskColumnRejected";
    this.problem = problem;
  }
}

export class TaskColumnHasTasks extends Error {
  constructor() {
    super("has-tasks");
    this.name = "TaskColumnHasTasks";
  }
}

export type TaskColumnsStore = {
  list(): Promise<TaskColumn[]>;
  add(name: string): Promise<TaskColumn>;
  rename(id: string, name: string): Promise<TaskColumn>;
  remove(id: string): Promise<void>;
};

const DEFAULT_URL = "/api/admin/tasks/columns/";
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

function readColumn(value: unknown): TaskColumn {
  if (!isObject(value) || !hasOnlyKeys(value, ["id", "name"])) throw requestFailure();
  if (typeof value.id !== "string" || typeof value.name !== "string") throw requestFailure();
  return { id: value.id, name: value.name };
}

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
  if (response.status === 409 && error === "duplicate") throw new TaskColumnRejected("duplicate");
  if (
    response.status === 400 &&
    (error === "name-required" || error === "name-too-long" || error === "name-bad-character")
  ) {
    throw new TaskColumnRejected(error);
  }
}

async function readOne(response: Response): Promise<TaskColumn> {
  await readRejection(response);
  if (response.status !== 200) throw requestFailure();
  const body = await readJson(response);
  if (!isObject(body) || !hasOnlyKeys(body, ["column"])) throw requestFailure();
  return readColumn(body.column);
}

export function createHttpTaskColumnsStore(url: string = DEFAULT_URL): TaskColumnsStore {
  return {
    async list() {
      const response = await send(url, "GET");
      if (response.status !== 200) throw requestFailure();
      const body = await readJson(response);
      if (!isObject(body) || !hasOnlyKeys(body, ["columns"]) || !Array.isArray(body.columns)) throw requestFailure();
      return (body.columns as unknown[]).map(readColumn);
    },
    async add(name) {
      return readOne(await send(url, "POST", { name }));
    },
    async rename(id, name) {
      return readOne(await send(url + "?id=" + encodeURIComponent(id), "PUT", { name }));
    },
    async remove(id) {
      const response = await send(url + "?id=" + encodeURIComponent(id), "DELETE");
      if (response.status === 409) {
        let refusal: unknown;
        try {
          refusal = (await response.clone().json()) as unknown;
        } catch {
          refusal = null;
        }
        if (isObject(refusal) && hasOnlyKeys(refusal, ["error"]) && refusal.error === "has-tasks") {
          throw new TaskColumnHasTasks();
        }
      }
      if (response.status !== 200) throw requestFailure();
      const body = await readJson(response);
      if (!isObject(body) || !hasOnlyKeys(body, ["deleted"]) || body.deleted !== true) throw requestFailure();
    },
  };
}
