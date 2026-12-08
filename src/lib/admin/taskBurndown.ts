// The pure rules of a sprint's burndown: the days, the points left, the ideal line and every text. Client-safe.
import { formatDay, shiftDay } from "@/lib/admin/calendar";
import { singaporeDay } from "@/lib/admin/singaporeDay";
import type { Task } from "@/lib/admin/tasks";
import type { TaskSprint, TaskSprintLink } from "@/lib/admin/taskSprints";

export type BurndownDay = { day: string; label: string; ideal: number; left: number | null };
export type Burndown = {
  sprint: TaskSprint;
  today: string;
  taskCount: number;
  hasUnestimated: boolean;
  total: number;
  tooLong: boolean;
  days: BurndownDay[];
};
export type BurndownState =
  | { status: "loading" }
  | { status: "failed" }
  | { status: "ready"; burndown: Burndown };

export const BURNDOWN_MAX_DAYS = 366;

export const BURNDOWN_MESSAGES = {
  loading: "Loading the burndown",
  failed: "The burndown could not be loaded. Try again.",
  noTasks: "No tasks in this sprint yet",
  tooLong: "This sprint is longer than 366 days, so no burndown is drawn.",
  unestimated: "Tasks without an estimate count as 1 point.",
  legend: "Solid line with dots: points left. Dashed line: ideal.",
  notYet: "Not yet",
  close: "Close burndown",
  chartLoading: "Loading the chart",
} as const;

export const BURNDOWN_SECTION_LABEL = "Sprint burndown";
export const BURNDOWN_CHART_LABEL = "Burndown chart";
export const BURNDOWN_TABLE_LABEL = "Points left each day";

export function burndownPoints(task: Task): number {
  return task.points ?? 1;
}

export function dayLabel(day: string): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return "";
  return formatDay(day).replace(/ \d{4}$/, "");
}

export function burndownToday(now: string): string | null {
  const ms = Date.parse(now);
  if (Number.isNaN(ms)) return null;
  return singaporeDay(new Date(ms));
}

export function buildBurndown(input: {
  sprint: TaskSprint;
  tasks: readonly Task[];
  links: readonly TaskSprintLink[];
  today: string;
}): Burndown {
  const { sprint, tasks, links, today } = input;
  const linked = new Set(links.filter((l) => l.sprintId === sprint.id).map((l) => l.taskId));
  const mine = tasks.filter((t) => linked.has(t.id));
  const total = mine.reduce((sum, t) => sum + burndownPoints(t), 0);
  const hasUnestimated = mine.some((t) => t.points === null);

  const dayTexts: string[] = [];
  let day = sprint.startDate;
  while (day <= sprint.endDate && dayTexts.length < BURNDOWN_MAX_DAYS + 1) {
    dayTexts.push(day);
    const next = shiftDay(day, 1);
    if (next === day) break;
    day = next;
  }
  const tooLong = dayTexts.length > BURNDOWN_MAX_DAYS;

  let days: BurndownDay[] = [];
  if (mine.length > 0 && !tooLong) {
    const n = dayTexts.length;
    days = dayTexts.map((d, i) => {
      const ideal = n === 1 ? 0 : Math.round(((total * (n - 1 - i)) / (n - 1)) * 100) / 100;
      const counted = today >= sprint.startDate && d <= today;
      const left = counted
        ? mine
            .filter((t) => t.finishedOn === null || t.finishedOn > d)
            .reduce((sum, t) => sum + burndownPoints(t), 0)
        : null;
      return { day: d, label: dayLabel(d), ideal, left };
    });
  }

  return { sprint, today, taskCount: mine.length, hasUnestimated, total, tooLong, days };
}

export function numberText(value: number): string {
  return String(Math.round(value * 100) / 100);
}

export function pointsLeftText(left: number): string {
  return left === 1 ? "1 point left" : `${numberText(left)} points left`;
}

export function readoutText(day: BurndownDay): string {
  const ideal = `(ideal ${numberText(day.ideal)})`;
  if (day.left === null) return `${day.label}: not counted yet ${ideal}`;
  return `${day.label}: ${pointsLeftText(day.left)} ${ideal}`;
}

export function burndownTitle(name: string): string {
  return `Burndown for ${name}`;
}

export function burndownTodayText(today: string): string {
  return `Days are Singapore days. Today is ${dayLabel(today)}.`;
}
