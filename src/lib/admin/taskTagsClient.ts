import {
  isTagColour,
  TAG_NAME_PROBLEMS,
  type TagColour,
  type TagNameProblem,
  type TaskTag,
  type TaskTagLink,
} from "@/lib/admin/taskTags";
import { readDeleteReply, readEnvelope, readList, rejectIfRefused, Rejected, request, type Reply } from "@/lib/admin/restClient";
import { hasOnlyKeys, isObject, requestFailure } from "@/lib/admin/wire";

export class TaskTagRejected extends Rejected<TagNameProblem> {
  constructor(problem: TagNameProblem) {
    super(problem, "TaskTagRejected");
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

function readOne(reply: Reply): TaskTag {
  rejectIfRefused<TagNameProblem>(
    reply,
    { 400: TAG_NAME_PROBLEMS, 409: ["duplicate"] },
    (p) => new TaskTagRejected(p),
  );
  if (reply.status !== 200) throw requestFailure();
  return readEnvelope(reply.body, "tag", readTag);
}

function readTagIds(value: unknown): string[] {
  return readList(value, (id) => {
    if (typeof id !== "string") throw requestFailure();
    return id;
  });
}

export function createHttpTaskTagsStore(url: string = DEFAULT_URL): TaskTagsStore {
  return {
    async list() {
      const { status, body } = await request(url, "GET");
      if (status !== 200) throw requestFailure();
      if (!isObject(body) || !hasOnlyKeys(body, ["tags", "links"])) throw requestFailure();
      return { tags: readList(body.tags, readTag), links: readList(body.links, readLink) };
    },
    async add(name, colour) {
      return readOne(await request(url, "POST", { name, colour }));
    },
    async change(id, name, colour) {
      return readOne(await request(url + "?id=" + encodeURIComponent(id), "PUT", { name, colour }));
    },
    async remove(id) {
      const { status, body } = await request(url + "?id=" + encodeURIComponent(id), "DELETE");
      readDeleteReply(status, body);
    },
    async setForTask(taskId, tagIds) {
      const { status, body } = await request(url + "?taskId=" + encodeURIComponent(taskId), "PATCH", { tagIds });
      if (status !== 200) throw requestFailure();
      return readEnvelope(body, "tagIds", readTagIds);
    },
  };
}
