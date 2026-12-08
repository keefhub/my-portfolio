import { isPointsValue, isTaskPriority, type Task, type TaskProblem, type TaskValues } from "@/lib/admin/tasks";
import { isDayText } from "@/lib/admin/calendar";
import { hasOnlyKeys, isObject, requestFailure } from "@/lib/admin/wire";

export class TaskRejected extends Error {
  readonly problem: TaskProblem;
  constructor(problem: TaskProblem) {
    super(problem);
    this.name = "TaskRejected";
    this.problem = problem;
  }
}

export type TasksStore = {
  list(): Promise<Task[]>;
  add(columnId: string, values: TaskValues): Promise<Task>;
  change(id: string, values: TaskValues): Promise<Task>;
  remove(id: string): Promise<void>;
};

const DEFAULT_URL = "/api/admin/tasks/";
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

function readTask(value: unknown): Task {
  if (!isObject(value) || !hasOnlyKeys(value, ["id", "columnId", "title", "description", "priority", "dueDate", "points", "finishedOn"])) {
    throw requestFailure();
  }
  const { id, columnId, title, description, priority, dueDate, points, finishedOn } = value;
  if (
    typeof id !== "string" ||
    typeof columnId !== "string" ||
    typeof title !== "string" ||
    typeof description !== "string" ||
    !isTaskPriority(priority) ||
    (dueDate !== null && typeof dueDate !== "string") ||
    (points !== null && !isPointsValue(points)) ||
    (finishedOn !== null && !(typeof finishedOn === "string" && isDayText(finishedOn)))
  ) {
    throw requestFailure();
  }
  return { id, columnId, title, description, priority, dueDate, points, finishedOn };
}

const PROBLEMS: readonly string[] = [
  "title-required",
  "title-too-long",
  "description-too-long",
  "due-invalid",
  "bad-character",
  "points-invalid",
];

async function readRejection(response: Response): Promise<void> {
  if (response.status !== 400) return;
  let body: unknown;
  try {
    body = (await response.clone().json()) as unknown;
  } catch {
    return;
  }
  if (!isObject(body) || !hasOnlyKeys(body, ["error"])) return;
  if (typeof body.error === "string" && PROBLEMS.includes(body.error)) {
    throw new TaskRejected(body.error as TaskProblem);
  }
}

async function readOne(response: Response): Promise<Task> {
  await readRejection(response);
  if (response.status !== 200) throw requestFailure();
  const body = await readJson(response);
  if (!isObject(body) || !hasOnlyKeys(body, ["task"])) throw requestFailure();
  return readTask(body.task);
}

export function createHttpTasksStore(url: string = DEFAULT_URL): TasksStore {
  return {
    async list() {
      const response = await send(url, "GET");
      if (response.status !== 200) throw requestFailure();
      const body = await readJson(response);
      if (!isObject(body) || !hasOnlyKeys(body, ["tasks"]) || !Array.isArray(body.tasks)) throw requestFailure();
      return (body.tasks as unknown[]).map(readTask);
    },
    async add(columnId, values) {
      return readOne(
        await send(url, "POST", {
          columnId,
          title: values.title,
          description: values.description,
          priority: values.priority,
          dueDate: values.dueDate,
          ...(values.points !== undefined ? { points: values.points } : {}),
          ...(values.repeats !== undefined ? { repeats: values.repeats } : {}),
          ...(values.sprintId !== undefined ? { sprintId: values.sprintId } : {}),
        }),
      );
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
    async change(id, values) {
      return readOne(
        await send(url + "?id=" + encodeURIComponent(id), "PUT", {
          title: values.title,
          description: values.description,
          priority: values.priority,
          dueDate: values.dueDate,
          ...(values.points !== undefined ? { points: values.points } : {}),
          ...(values.repeats !== undefined ? { repeats: values.repeats } : {}),
          ...(values.sprintId !== undefined ? { sprintId: values.sprintId } : {}),
        }),
      );
    },
  };
}
