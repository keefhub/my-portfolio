import { isDayText, shiftDay } from "@/lib/admin/calendar";
import type { TaskColumn } from "@/lib/admin/taskColumns";
import type { Task } from "@/lib/admin/tasks";

// The rules of the My tasks card on the Overview. Pure: it reads nothing and stores nothing.

export type MyTask = { id: string; title: string };

export type MyTasksSummary = {
  empty: boolean;
  overdue: MyTask[];
  dueThisWeek: MyTask[];
  inProgress: MyTask[];
};

export const MY_TASKS_LIST_LIMIT = 5;
export const MY_TASKS_WEEK_DAYS = 6;

export const MY_TASKS_TEXTS = {
  label: "My tasks",
  overdue: "Overdue",
  dueThisWeek: "Due this week",
  inProgress: "In progress",
  empty: "Nothing needs you right now",
  loading: "Loading your tasks",
  failed: "Your tasks could not be loaded.",
  open: "Open Tasks",
} as const;

export function weekEnd(today: string): string {
  return shiftDay(today, MY_TASKS_WEEK_DAYS);
}

export function summariseMyTasks(input: {
  tasks: readonly Task[];
  columns: readonly TaskColumn[];
  today: string;
  isOverdue: (task: Task) => boolean;
}): MyTasksSummary {
  const { tasks, columns, today, isOverdue } = input;
  const first = columns.length > 0 ? columns[0].id : null;
  const end = isDayText(today) ? weekEnd(today) : null;
  const overdue: MyTask[] = [];
  const dueThisWeek: MyTask[] = [];
  const inProgress: MyTask[] = [];
  for (const task of tasks) {
    if (task.finishedOn !== null) continue;
    const entry = { id: task.id, title: task.title };
    const late = isOverdue(task);
    if (late) overdue.push(entry);
    if (
      !late &&
      end !== null &&
      task.dueDate !== null &&
      isDayText(task.dueDate) &&
      task.dueDate >= today &&
      task.dueDate <= end
    ) {
      dueThisWeek.push(entry);
    }
    if (first !== null && task.columnId !== first) inProgress.push(entry);
  }
  return { empty: tasks.length === 0, overdue, dueThisWeek, inProgress };
}

export function countText(label: string, count: number): string {
  return `${label} ${count}`;
}

export function moreText(hidden: number): string {
  return `and ${hidden} more`;
}

export function shownTitles(list: readonly MyTask[]): MyTask[] {
  return list.slice(0, MY_TASKS_LIST_LIMIT);
}
