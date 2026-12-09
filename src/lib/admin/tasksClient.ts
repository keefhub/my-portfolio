import { type Task, type TaskProblem, type TaskValues, TASK_PROBLEMS } from "@/lib/admin/tasks";
import { readTask } from "@/lib/admin/taskWire";
import { readDeleteReply, readEnvelope, readList, readRejection, Rejected, request, type Reply } from "@/lib/admin/restClient";
import { hasOnlyKeys, isObject, requestFailure } from "@/lib/admin/wire";

export class TaskRejected extends Rejected<TaskProblem> {
  constructor(problem: TaskProblem) {
    super(problem, "TaskRejected");
  }
}

export type TasksStore = {
  list(): Promise<Task[]>;
  add(columnId: string, values: TaskValues): Promise<Task>;
  change(id: string, values: TaskValues): Promise<Task>;
  remove(id: string): Promise<void>;
};

const DEFAULT_URL = "/api/admin/tasks/";

function readOne(reply: Reply): Task {
  const problem = readRejection(reply, { 400: TASK_PROBLEMS });
  if (problem !== null) throw new TaskRejected(problem);
  if (reply.status !== 200) throw requestFailure();
  return readEnvelope(reply.body, "task", readTask);
}

function valuesBody(values: TaskValues): Record<string, unknown> {
  return {
    title: values.title,
    description: values.description,
    priority: values.priority,
    dueDate: values.dueDate,
    ...(values.points !== undefined ? { points: values.points } : {}),
    ...(values.repeats !== undefined ? { repeats: values.repeats } : {}),
    ...(values.sprintId !== undefined ? { sprintId: values.sprintId } : {}),
  };
}

export function createHttpTasksStore(url: string = DEFAULT_URL): TasksStore {
  return {
    async list() {
      const { status, body } = await request(url, "GET");
      if (status !== 200) throw requestFailure();
      if (!isObject(body) || !hasOnlyKeys(body, ["tasks"])) throw requestFailure();
      return readList(body.tasks, readTask);
    },
    async add(columnId, values) {
      return readOne(await request(url, "POST", { columnId, ...valuesBody(values) }));
    },
    async remove(id) {
      const { status, body } = await request(url + "?id=" + encodeURIComponent(id), "DELETE");
      readDeleteReply(status, body);
    },
    async change(id, values) {
      return readOne(await request(url + "?id=" + encodeURIComponent(id), "PUT", valuesBody(values)));
    },
  };
}
