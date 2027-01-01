import { createHttpTaskChecklistStore } from "@/lib/admin/taskChecklistClient";
import { createHttpTaskColumnsStore } from "@/lib/admin/taskColumnsClient";
import { createHttpTaskDoneColumnStore } from "@/lib/admin/taskDoneColumnClient";
import { createHttpTaskLinksStore } from "@/lib/admin/taskLinksClient";
import { createHttpTaskMoveStore } from "@/lib/admin/taskMoveClient";
import { createHttpTaskNotesStore } from "@/lib/admin/taskNotesClient";
import { createHttpTaskRepeatsStore } from "@/lib/admin/taskRepeatsClient";
import { createHttpTaskSprintsStore } from "@/lib/admin/taskSprintsClient";
import { createHttpTaskTagsStore } from "@/lib/admin/taskTagsClient";
import { createHttpTaskTimeStore } from "@/lib/admin/taskTimeClient";
import { createHttpTasksStore } from "@/lib/admin/tasksClient";

// The browser stores of the Tasks section, made once. The board and the My tasks card read through these.
export const columnsStore = createHttpTaskColumnsStore();
export const doneStore = createHttpTaskDoneColumnStore();
export const tasksStore = createHttpTasksStore();
export const tagsStore = createHttpTaskTagsStore();
export const checklistStore = createHttpTaskChecklistStore();
export const notesStore = createHttpTaskNotesStore();
export const timeStore = createHttpTaskTimeStore();
export const moveStore = createHttpTaskMoveStore();
export const repeatsStore = createHttpTaskRepeatsStore();
export const sprintsStore = createHttpTaskSprintsStore();
export const linksStore = createHttpTaskLinksStore();
