import "server-only";
import { singaporeDay } from "@/lib/admin/singaporeDay";
import { isObject } from "@/lib/admin/wire";
import { readStandInList, readStandInValue } from "@/lib/server/standin";

// The finish day of the done column. The day comes from the one shared helper; on the stand-in a test may set the clock.

export async function finishDay(path: string | null): Promise<string> {
  let clock = new Date();
  if (path !== null) {
    const stored = await readStandInValue(path, "taskFinishNow");
    if (typeof stored === "string" && !Number.isNaN(Date.parse(stored))) clock = new Date(Date.parse(stored));
  }
  return singaporeDay(clock);
}

// The stand-in mark: the stored column id when that column still exists, otherwise null.
export async function standInDoneColumnId(path: string): Promise<string | null> {
  const stored = await readStandInValue(path, "task_done_column");
  if (typeof stored !== "string") return null;
  const columns = await readStandInList(path, "task_columns");
  return columns.some((column) => isObject(column) && column.id === stored) ? stored : null;
}
