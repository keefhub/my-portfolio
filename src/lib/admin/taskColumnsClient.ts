import { COLUMN_NAME_PROBLEMS, type ColumnNameProblem, type TaskColumn } from "@/lib/admin/taskColumns";
import { readEnvelope, readList, readRejection, rejectIfRefused, Rejected, request, type Reply } from "@/lib/admin/restClient";
import { hasOnlyKeys, isObject, requestFailure } from "@/lib/admin/wire";

export class TaskColumnRejected extends Rejected<ColumnNameProblem> {
  constructor(problem: ColumnNameProblem) {
    super(problem, "TaskColumnRejected");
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

function readColumn(value: unknown): TaskColumn {
  if (!isObject(value) || !hasOnlyKeys(value, ["id", "name"])) throw requestFailure();
  if (typeof value.id !== "string" || typeof value.name !== "string") throw requestFailure();
  return { id: value.id, name: value.name };
}

function readOne(reply: Reply): TaskColumn {
  rejectIfRefused<ColumnNameProblem>(
    reply,
    { 400: COLUMN_NAME_PROBLEMS, 409: ["duplicate"] },
    (p) => new TaskColumnRejected(p),
  );
  if (reply.status !== 200) throw requestFailure();
  return readEnvelope(reply.body, "column", readColumn);
}

export function createHttpTaskColumnsStore(url: string = DEFAULT_URL): TaskColumnsStore {
  return {
    async list() {
      const { status, body } = await request(url, "GET");
      if (status !== 200) throw requestFailure();
      return readEnvelope(body, "columns", (value) => readList(value, readColumn));
    },
    async add(name) {
      return readOne(await request(url, "POST", { name }));
    },
    async rename(id, name) {
      return readOne(await request(url + "?id=" + encodeURIComponent(id), "PUT", { name }));
    },
    async remove(id) {
      const reply = await request(url + "?id=" + encodeURIComponent(id), "DELETE");
      if (readRejection(reply, { 409: ["has-tasks"] }) !== null) throw new TaskColumnHasTasks();
      if (reply.status !== 200) throw requestFailure();
      if (!isObject(reply.body) || !hasOnlyKeys(reply.body, ["deleted"]) || reply.body.deleted !== true) {
        throw requestFailure();
      }
    },
  };
}
