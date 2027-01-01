import "server-only";
import { ownSchemaRunner } from "@/lib/server/database";
import { TASK_SCHEMA_STATEMENTS } from "@/lib/server/taskSql";
import { TASK_TAG_SCHEMA_STATEMENTS } from "@/lib/server/taskTagSql";
import { TASK_CHECKLIST_SCHEMA_STATEMENTS } from "@/lib/server/taskChecklistSql";
import { TASK_NOTE_SCHEMA_STATEMENTS } from "@/lib/server/taskNoteSql";
import { TASK_SEARCH_SCHEMA_STATEMENTS } from "@/lib/server/taskSearchSql";
import { TASK_TIME_SCHEMA_STATEMENTS } from "@/lib/server/taskTimeSql";
import { REMINDER_RUN_SCHEMA_STATEMENTS, REMINDER_SCHEMA_STATEMENTS } from "@/lib/server/reminderSql";

// The first-use runners of the task board and reminder tables. Each is its own first-use step (see ownSchemaRunner in database.ts).

// The task board tables: run only by the task column service.
export const runTasks = ownSchemaRunner({
  step: "tasks",
  statements: TASK_SCHEMA_STATEMENTS,
  marker: "tasksUnreachable",
  message: "The task storage is unavailable.",
  code: "TASKS",
});

// The task tag tables (they reference tasks, so the task tables come first): run only by the tag service.
export const runTags = ownSchemaRunner({
  step: "tags",
  statements: [...TASK_SCHEMA_STATEMENTS, ...TASK_TAG_SCHEMA_STATEMENTS],
  marker: "tagsUnreachable",
  message: "The tag storage is unavailable.",
  code: "TAGS",
});

// The checklist item table (it references tasks, so the task tables come first): run only by the checklist service.
export const runChecklist = ownSchemaRunner({
  step: "checklist",
  statements: [...TASK_SCHEMA_STATEMENTS, ...TASK_CHECKLIST_SCHEMA_STATEMENTS],
  marker: "checklistUnreachable",
  message: "The checklist storage is unavailable.",
  code: "CHECKLIST",
});

// The dated notes table (it references tasks, so the task tables come first): run only by the notes service.
export const runTaskNotes = ownSchemaRunner({
  step: "taskNotes",
  statements: [...TASK_SCHEMA_STATEMENTS, ...TASK_NOTE_SCHEMA_STATEMENTS],
  marker: "taskNotesUnreachable",
  message: "The notes storage is unavailable.",
  code: "TASK_NOTES",
});

// The time entries and timers tables (they reference tasks, so the task tables come first): run only by the time service.
export const runTaskTime = ownSchemaRunner({
  step: "taskTime",
  statements: [...TASK_SCHEMA_STATEMENTS, ...TASK_TIME_SCHEMA_STATEMENTS],
  marker: "taskTimeUnreachable",
  message: "The time storage is unavailable.",
  code: "TASK_TIME",
});

// The push subscription table (it references nothing): run only by the reminder service.
export const runReminders = ownSchemaRunner({ step: "reminders", statements: REMINDER_SCHEMA_STATEMENTS, marker: "remindersUnreachable", message: "The reminder storage is unavailable.", code: "REMINDERS" });

// The sent-day record and the subscriptions it follows: run only by the daily reminder.
export const runDailyReminder = ownSchemaRunner({ step: "dailyReminder", statements: REMINDER_RUN_SCHEMA_STATEMENTS, marker: "dailyReminderUnreachable", message: "The reminder record is unavailable.", code: "DAILY_REMINDER" });

// The pieces of task text kept for questions, with the task tables they are read from: run only by the task text functions.
export const runTaskSearch = ownSchemaRunner({ step: "taskSearch", statements: [...TASK_SCHEMA_STATEMENTS, ...TASK_CHECKLIST_SCHEMA_STATEMENTS, ...TASK_NOTE_SCHEMA_STATEMENTS, ...TASK_SEARCH_SCHEMA_STATEMENTS], marker: "taskSearchUnreachable", message: "The task search storage is unavailable.", code: "TASK_SEARCH" });
