import type { Task, TaskPriority } from "@/lib/admin/tasks";
import type { TaskTag, TaskTagLink } from "@/lib/admin/taskTags";

export type FilterValues = {
  tagId: string | null;
  priority: TaskPriority | null;
  overdue: boolean;
  text: string;
};

export const NO_FILTERS: FilterValues = { tagId: null, priority: null, overdue: false, text: "" };

export const FILTER_TEXTS = {
  groupLabel: "Task filters",
  button: "Filters",
  choicesLabel: "Filter choices",
  tag: "Tag",
  allTags: "All tags",
  priority: "Priority",
  allPriorities: "All priorities",
  overdue: "Overdue",
  search: "Search tasks",
  clear: "Clear filters",
  noMatch: "No tasks match these filters",
} as const;

// A chosen tag that is no longer in the tags list counts as no tag.
export function effectiveFilters(values: FilterValues, tags: readonly TaskTag[]): FilterValues {
  if (values.tagId === null || tags.some((tag) => tag.id === values.tagId)) return values;
  return { ...values, tagId: null };
}

export function filtersActive(values: FilterValues): boolean {
  return values.tagId !== null || values.priority !== null || values.overdue || values.text.trim() !== "";
}

export function filterTasks(
  tasks: readonly Task[],
  values: FilterValues,
  context: { links: readonly TaskTagLink[]; isOverdue: (task: Task) => boolean },
): Task[] {
  if (!filtersActive(values)) return [...tasks];
  const needle = values.text.trim().toLowerCase();
  return tasks.filter((task) => {
    if (values.tagId !== null) {
      const tagId = values.tagId;
      if (!context.links.some((link) => link.taskId === task.id && link.tagId === tagId)) return false;
    }
    if (values.priority !== null && task.priority !== values.priority) return false;
    if (values.overdue && !context.isOverdue(task)) return false;
    if (needle !== "" && !task.title.toLowerCase().includes(needle) && !task.description.toLowerCase().includes(needle)) {
      return false;
    }
    return true;
  });
}

export function filterCountText(matching: number, total: number): string {
  return `${matching} of ${total} ${total === 1 ? "task" : "tasks"}`;
}
