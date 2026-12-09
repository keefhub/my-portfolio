import { isActiveRepeat, type ActiveRepeat } from "@/lib/admin/taskRepeat";
import { readEnvelope, readList, request } from "@/lib/admin/restClient";
import { hasOnlyKeys, isObject, requestFailure } from "@/lib/admin/wire";

export type TaskRepeatsStore = {
  list(): Promise<Array<{ taskId: string; period: ActiveRepeat }>>;
};

const DEFAULT_URL = "/api/admin/tasks/repeats/";

function readRepeat(entry: unknown): { taskId: string; period: ActiveRepeat } {
  if (!isObject(entry) || !hasOnlyKeys(entry, ["taskId", "period"])) throw requestFailure();
  const { taskId, period } = entry;
  if (typeof taskId !== "string" || !isActiveRepeat(period)) throw requestFailure();
  return { taskId, period };
}

export function createHttpTaskRepeatsStore(url: string = DEFAULT_URL): TaskRepeatsStore {
  return {
    async list() {
      const { status, body } = await request(url, "GET");
      if (status !== 200) throw requestFailure();
      return readEnvelope(body, "repeats", (value) => readList(value, readRepeat));
    },
  };
}
