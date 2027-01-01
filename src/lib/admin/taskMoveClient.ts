import type { Task } from "@/lib/admin/tasks";
import type { TaskMove } from "@/lib/admin/taskMove";
import { readTask } from "@/lib/admin/taskWire";
import { readEnvelope, readList, request } from "@/lib/admin/restClient";
import { requestFailure } from "@/lib/admin/wire";

export type TaskMoveStore = { move(move: TaskMove): Promise<Task[]> };

const DEFAULT_URL = "/api/admin/tasks/move/";

export function createHttpTaskMoveStore(url: string = DEFAULT_URL): TaskMoveStore {
  return {
    async move(move) {
      const { status, body } = await request(url, "POST", { id: move.id, columnId: move.columnId, index: move.index });
      if (status !== 200) throw requestFailure();
      return readEnvelope(body, "tasks", (value) => readList(value, readTask));
    },
  };
}
