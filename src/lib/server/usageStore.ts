import "server-only";
import { readUsageSums, recordUsage, type UsageKind } from "@/lib/server/database";

// How many requests were made on the current UTC day and in the current UTC month, per kind. Only counts pass
// through here, never any question or answer wording.

const RECORD_WAIT_MS = 1000;

export type Usage = {
  questions: { today: number; month: number };
  study: { today: number; month: number };
};

// Saves one use. Waits for the write for at most a second, never throws, never rejects; a write that is still
// running past the cap may still land, and its late failure is swallowed.
export async function recordUse(kind: UsageKind): Promise<void> {
  try {
    const write = recordUsage(kind).then(
      () => undefined,
      () => undefined,
    );
    let timer: ReturnType<typeof setTimeout> | undefined;
    const cap = new Promise<void>((resolve) => {
      timer = setTimeout(resolve, RECORD_WAIT_MS);
    });
    try {
      await Promise.race([write, cap]);
    } finally {
      if (timer !== undefined) clearTimeout(timer);
    }
  } catch {
    // A count that cannot be saved never changes the reply.
  }
}

export async function readUsage(): Promise<Usage> {
  const sums = await readUsageSums();
  return { questions: sums.question, study: sums.study };
}
