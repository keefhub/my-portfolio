import { isDayText } from "@/lib/admin/calendar";
import {
  isSprintProblem,
  type SprintProblem,
  type SprintValues,
  type TaskSprint,
  type TaskSprintLink,
} from "@/lib/admin/taskSprints";
import { hasOnlyKeys, isObject, requestFailure } from "@/lib/admin/wire";

export class TaskSprintRejected extends Error {
  readonly problem: SprintProblem;

  constructor(problem: SprintProblem) {
    super(problem);
    this.problem = problem;
  }
}

export type TaskSprintsStore = {
  list(): Promise<{ sprints: TaskSprint[]; links: TaskSprintLink[] }>;
  add(values: SprintValues): Promise<TaskSprint>;
  remove(id: string): Promise<void>;
};

const DEFAULT_URL = "/api/admin/tasks/sprints/";
const TIMEOUT_MS = 10000;

function readSprint(value: unknown): TaskSprint {
  if (!isObject(value) || !hasOnlyKeys(value, ["id", "name", "startDate", "endDate"])) throw requestFailure();
  const { id, name, startDate, endDate } = value;
  if (typeof id !== "string" || typeof name !== "string") throw requestFailure();
  if (typeof startDate !== "string" || !isDayText(startDate)) throw requestFailure();
  if (typeof endDate !== "string" || !isDayText(endDate)) throw requestFailure();
  return { id, name, startDate, endDate };
}

function readLink(value: unknown): TaskSprintLink {
  if (!isObject(value) || !hasOnlyKeys(value, ["taskId", "sprintId"])) throw requestFailure();
  const { taskId, sprintId } = value;
  if (typeof taskId !== "string" || typeof sprintId !== "string") throw requestFailure();
  return { taskId, sprintId };
}

async function send(url: string, init: RequestInit): Promise<{ status: number; body: unknown }> {
  let response: Response;
  try {
    response = await fetch(url, { ...init, cache: "no-store", signal: AbortSignal.timeout(TIMEOUT_MS) });
  } catch {
    throw requestFailure();
  }
  let body: unknown;
  try {
    body = (await response.json()) as unknown;
  } catch {
    throw requestFailure();
  }
  return { status: response.status, body };
}

export function createHttpTaskSprintsStore(url: string = DEFAULT_URL): TaskSprintsStore {
  return {
    async list() {
      const { status, body } = await send(url, { method: "GET" });
      if (status !== 200) throw requestFailure();
      if (!isObject(body) || !hasOnlyKeys(body, ["sprints", "links"])) throw requestFailure();
      if (!Array.isArray(body.sprints) || !Array.isArray(body.links)) throw requestFailure();
      return { sprints: (body.sprints as unknown[]).map(readSprint), links: (body.links as unknown[]).map(readLink) };
    },
    async add(values) {
      const { status, body } = await send(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: values.name, startDate: values.startDate, endDate: values.endDate }),
      });
      if (status === 400 || status === 409) {
        if (isObject(body) && hasOnlyKeys(body, ["error"]) && isSprintProblem(body.error)) {
          throw new TaskSprintRejected(body.error);
        }
        throw requestFailure();
      }
      if (status !== 200) throw requestFailure();
      if (!isObject(body) || !hasOnlyKeys(body, ["sprint"])) throw requestFailure();
      return readSprint(body.sprint);
    },
    async remove(id) {
      let response: Response;
      try {
        response = await fetch(url + "?id=" + encodeURIComponent(id), {
          method: "DELETE",
          cache: "no-store",
          signal: AbortSignal.timeout(TIMEOUT_MS),
        });
      } catch {
        throw requestFailure();
      }
      let body: unknown;
      try {
        body = (await response.json()) as unknown;
      } catch {
        throw requestFailure();
      }
      if (response.status === 200 && isObject(body) && hasOnlyKeys(body, ["deleted"]) && body.deleted === true) return;
      if (response.status === 404 && isObject(body) && hasOnlyKeys(body, ["error"]) && body.error === "not-found") return;
      throw requestFailure();
    },
  };
}
