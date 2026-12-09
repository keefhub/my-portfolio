import { isDayText } from "@/lib/admin/calendar";
import {
  SPRINT_PROBLEMS,
  type SprintProblem,
  type SprintValues,
  type TaskSprint,
  type TaskSprintLink,
} from "@/lib/admin/taskSprints";
import { readDeleteReply, readList, readEnvelope, rejectIfRefused, Rejected, request } from "@/lib/admin/restClient";
import { hasOnlyKeys, isObject, requestFailure } from "@/lib/admin/wire";

export class TaskSprintRejected extends Rejected<SprintProblem> {
  constructor(problem: SprintProblem) {
    super(problem, "TaskSprintRejected");
  }
}

export type TaskSprintsStore = {
  list(): Promise<{ sprints: TaskSprint[]; links: TaskSprintLink[] }>;
  add(values: SprintValues): Promise<TaskSprint>;
  remove(id: string): Promise<void>;
};

const DEFAULT_URL = "/api/admin/tasks/sprints/";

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

export function createHttpTaskSprintsStore(url: string = DEFAULT_URL): TaskSprintsStore {
  return {
    async list() {
      const { status, body } = await request(url, "GET");
      if (status !== 200) throw requestFailure();
      if (!isObject(body) || !hasOnlyKeys(body, ["sprints", "links"])) throw requestFailure();
      return { sprints: readList(body.sprints, readSprint), links: readList(body.links, readLink) };
    },
    async add(values) {
      const reply = await request(url, "POST", {
        name: values.name,
        startDate: values.startDate,
        endDate: values.endDate,
      });
      rejectIfRefused<SprintProblem>(
        reply,
        { 400: SPRINT_PROBLEMS, 409: SPRINT_PROBLEMS },
        (p) => new TaskSprintRejected(p),
      );
      if (reply.status !== 200) throw requestFailure();
      return readEnvelope(reply.body, "sprint", readSprint);
    },
    async remove(id) {
      const { status, body } = await request(url + "?id=" + encodeURIComponent(id), "DELETE");
      readDeleteReply(status, body);
    },
  };
}
