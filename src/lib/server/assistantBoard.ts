import "server-only";
import type { BoardData } from "@/lib/admin/assistantEdit";
import { createTaskChecklistService } from "@/lib/server/taskChecklistStore";
import { createTaskColumnService } from "@/lib/server/taskColumnStore";
import { createTaskLinkService } from "@/lib/server/taskLinkStore";
import { createTaskRepeatService } from "@/lib/server/taskRepeatStore";
import { createTaskSprintService } from "@/lib/server/taskSprintStore";
import { createTaskService } from "@/lib/server/taskStore";
import { createTaskTagService } from "@/lib/server/taskTagStore";

// The board as the assistant reads it to find one task. Read-only: it holds no write call.

export async function readBoard(withChoices: boolean): Promise<BoardData> {
  const links = createTaskLinkService();
  const [tasks, columns, tagData, items, sprintData, repeats, linkRows, choices] = await Promise.all([
    createTaskService().list(),
    createTaskColumnService().list(),
    createTaskTagService().list(),
    createTaskChecklistService().list(),
    createTaskSprintService().list(),
    createTaskRepeatService().list(),
    links.list(),
    withChoices ? links.choices() : Promise.resolve([]),
  ]);
  return {
    tasks,
    columns,
    tags: tagData.tags,
    tagLinks: tagData.links,
    items,
    sprints: sprintData.sprints,
    sprintLinks: sprintData.links,
    repeats,
    links: linkRows,
    choices,
  };
}
