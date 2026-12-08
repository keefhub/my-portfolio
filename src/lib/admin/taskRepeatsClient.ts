import { isActiveRepeat, type ActiveRepeat } from "@/lib/admin/taskRepeat";
import { hasOnlyKeys, isObject, requestFailure } from "@/lib/admin/wire";

export type TaskRepeatsStore = {
  list(): Promise<Array<{ taskId: string; period: ActiveRepeat }>>;
};

const DEFAULT_URL = "/api/admin/tasks/repeats/";
const TIMEOUT_MS = 10000;

export function createHttpTaskRepeatsStore(url: string = DEFAULT_URL): TaskRepeatsStore {
  return {
    async list() {
      let response: Response;
      try {
        response = await fetch(url, { method: "GET", cache: "no-store", signal: AbortSignal.timeout(TIMEOUT_MS) });
      } catch {
        throw requestFailure();
      }
      if (response.status !== 200) throw requestFailure();
      let body: unknown;
      try {
        body = (await response.json()) as unknown;
      } catch {
        throw requestFailure();
      }
      if (!isObject(body) || !hasOnlyKeys(body, ["repeats"]) || !Array.isArray(body.repeats)) throw requestFailure();
      return (body.repeats as unknown[]).map((entry) => {
        if (!isObject(entry) || !hasOnlyKeys(entry, ["taskId", "period"])) throw requestFailure();
        const { taskId, period } = entry;
        if (typeof taskId !== "string" || !isActiveRepeat(period)) throw requestFailure();
        return { taskId, period };
      });
    },
  };
}
