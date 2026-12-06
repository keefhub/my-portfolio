import { parseUsage, type UsageFigures } from "@/lib/admin/usage";

export type UsageStore = { read(): Promise<UsageFigures> };

const DEFAULT_URL = "/api/admin/study-notes/usage/";
const FAILED = "The request failed.";

function failure(): Error {
  return new Error(FAILED);
}

export function createHttpUsageStore(url: string = DEFAULT_URL): UsageStore {
  return {
    async read() {
      let response: Response;
      try {
        response = await fetch(url, { method: "GET", cache: "no-store", signal: AbortSignal.timeout(12000) });
      } catch {
        throw failure();
      }
      if (response.status !== 200) throw failure();
      let body: unknown;
      try {
        body = await response.json();
      } catch {
        throw failure();
      }
      const figures = parseUsage(body);
      if (figures === null) throw failure();
      return figures;
    },
  };
}
