import { isDayText } from "@/lib/admin/calendar";
import { NOTE_TEXT_PROBLEMS, type NoteProblem, type TaskNote } from "@/lib/admin/taskNotes";
import { readDeleteReply, readEnvelope, readList, rejectIfRefused, Rejected, request, type Reply } from "@/lib/admin/restClient";
import { hasOnlyKeys, isObject, requestFailure } from "@/lib/admin/wire";

export class TaskNotesRejected extends Rejected<NoteProblem> {
  constructor(problem: NoteProblem) {
    super(problem, "TaskNotesRejected");
  }
}

export type TaskNotesStore = {
  list(): Promise<TaskNote[]>;
  add(taskId: string, text: string): Promise<TaskNote>;
  changeText(id: string, text: string): Promise<TaskNote>;
  remove(id: string): Promise<void>;
};

const DEFAULT_URL = "/api/admin/tasks/notes/";

function readNote(value: unknown): TaskNote {
  if (!isObject(value) || !hasOnlyKeys(value, ["id", "taskId", "text", "date", "edited"])) throw requestFailure();
  const { id, taskId, text, date, edited } = value;
  if (
    typeof id !== "string" ||
    typeof taskId !== "string" ||
    typeof text !== "string" ||
    typeof date !== "string" ||
    !isDayText(date) ||
    typeof edited !== "boolean"
  ) {
    throw requestFailure();
  }
  return { id, taskId, text, date, edited };
}

function readOne(reply: Reply): TaskNote {
  rejectIfRefused<NoteProblem>(reply, { 400: NOTE_TEXT_PROBLEMS, 409: ["too-many"] }, (p) => new TaskNotesRejected(p));
  if (reply.status !== 200) throw requestFailure();
  return readEnvelope(reply.body, "note", readNote);
}

export function createHttpTaskNotesStore(url: string = DEFAULT_URL): TaskNotesStore {
  const noteUrl = (id: string): string => url + "?id=" + encodeURIComponent(id);
  return {
    async list() {
      const { status, body } = await request(url, "GET");
      if (status !== 200) throw requestFailure();
      return readEnvelope(body, "notes", (value) => readList(value, readNote));
    },
    async add(taskId, text) {
      return readOne(await request(url, "POST", { taskId, text }));
    },
    async changeText(id, text) {
      return readOne(await request(noteUrl(id), "PUT", { text }));
    },
    async remove(id) {
      const { status, body } = await request(noteUrl(id), "DELETE");
      readDeleteReply(status, body);
    },
  };
}
