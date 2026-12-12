import { singaporeDay } from "./singaporeDay";
import { createHttpTaskTimeStore, type TaskTimeStore } from "./taskTimeClient";

export async function readSingaporeToday(
  store: Pick<TaskTimeStore, "list"> = createHttpTaskTimeStore(),
): Promise<string | null> {
  try {
    const { now } = await store.list();
    const date = new Date(now);
    if (Number.isNaN(date.getTime())) return null;
    return singaporeDay(date);
  } catch {
    return null;
  }
}
