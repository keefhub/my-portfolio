import "server-only";
import type { TaskPriority } from "@/lib/admin/tasks";
import { tagsOfTask } from "@/lib/admin/taskTags";
import { createTaskService } from "@/lib/server/taskStore";
import { createTaskTagService } from "@/lib/server/taskTagStore";
import { createTaskColumnService } from "@/lib/server/taskColumnStore";
import { createTaskSprintService } from "@/lib/server/taskSprintStore";

// A read-only summary of the board for the assistant's request.
export const TASK_SUMMARY_LIMIT = 30;

export type TaskSummary = {
  tasks: { title: string; priority: TaskPriority; points: number | null; tags: string[] }[];
  columns: string[];
  sprints: string[];
};

export async function readTaskSummary(): Promise<TaskSummary> {
  const [recent, tagList, columns, sprintList] = await Promise.all([
    createTaskService().listRecent(TASK_SUMMARY_LIMIT),
    createTaskTagService().list(),
    createTaskColumnService().list(),
    createTaskSprintService().list(),
  ]);
  return {
    tasks: recent.map((task) => ({
      title: task.title,
      priority: task.priority,
      points: task.points,
      tags: tagsOfTask(tagList.tags, tagList.links, task.id).map((tag) => tag.name),
    })),
    columns: columns.map((column) => column.name),
    sprints: sprintList.sprints.map((sprint) => sprint.name),
  };
}
