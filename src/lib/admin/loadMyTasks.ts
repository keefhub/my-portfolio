import { burndownToday } from "@/lib/admin/taskBurndown";
import { dueState } from "@/lib/admin/taskDue";
import { summariseMyTasks, type MyTasksSummary } from "@/lib/admin/taskOverview";
import { columnsStore, tasksStore, timeStore } from "@/lib/admin/taskStores";

// The My tasks card reads the tasks and the clock together, and the columns only when a task exists.
export async function loadMyTasks(): Promise<MyTasksSummary> {
  const [tasks, timeData] = await Promise.all([tasksStore.list(), timeStore.list()]);
  const today = burndownToday(timeData.now);
  if (today === null) throw new Error("clock unreadable");
  const columns = tasks.length === 0 ? [] : await columnsStore.list();
  return summariseMyTasks({
    tasks,
    columns,
    today,
    isOverdue: (task) => dueState(task, null, today) === "overdue",
  });
}
