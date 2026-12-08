import "server-only";
import { isActiveRepeat, readStoredRepeat, type ActiveRepeat } from "@/lib/admin/taskRepeat";
import { clientFor, runTasks } from "@/lib/server/database";
import { readStandInList } from "@/lib/server/standin";
import { TASKS_REPEAT_LIST_SQL } from "@/lib/server/taskSql";

// The tasks that repeat: the read of the choices saved with the tasks.

export type RepeatRow = { taskId: string; period: ActiveRepeat };

export type TaskRepeatService = {
  list(): Promise<RepeatRow[]>;
};

const REPEATS_KEY = "task_repeats";

export function createTaskRepeatService(): TaskRepeatService {
  return {
    async list() {
      return runTasks("read", async (setting, path) => {
        if (path !== null) {
          const rows: RepeatRow[] = [];
          for (const element of await readStandInList(path, REPEATS_KEY)) {
            const stored = readStoredRepeat(element);
            if (stored !== null && isActiveRepeat(stored.period)) rows.push({ taskId: stored.taskId, period: stored.period });
          }
          return rows;
        }
        const found = await clientFor(setting).unsafe<Array<{ taskId: string; period: string }>>(TASKS_REPEAT_LIST_SQL);
        const rows: RepeatRow[] = [];
        for (const row of found) {
          if (isActiveRepeat(row.period)) rows.push({ taskId: row.taskId, period: row.period });
        }
        return rows;
      });
    },
  };
}
