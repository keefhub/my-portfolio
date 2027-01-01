import "server-only";
import { randomUUID } from "node:crypto";
import { LIST_ID_PATTERN } from "@/lib/admin/list";
import {
  checkSprintValues,
  readStoredLink,
  readStoredSprint,
  sortSprints,
  sprintKey,
  type SprintField,
  type SprintProblem,
  type TaskSprint,
  type TaskSprintLink,
} from "@/lib/admin/taskSprints";
import { hasOnlyKeys, isObject } from "@/lib/admin/wire";
import { clientFor, query, standInWriteQueue, type SqlRunner } from "@/lib/server/database";
import { runTasks } from "@/lib/server/taskRunners";
import { readStandInList, writeStandInList } from "@/lib/server/standin";
import {
  TASKS_SPRINT_CLEAR_SQL,
  TASKS_SPRINT_DELETE_SQL,
  TASKS_SPRINT_EXISTS_SQL,
  TASKS_SPRINT_INSERT_SQL,
  TASKS_SPRINT_LINKS_SQL,
  TASKS_SPRINT_LIST_SQL,
  TASKS_SPRINT_SET_SQL,
} from "@/lib/server/taskSql";

// The owner's sprints: list, add, delete. Talks only to the database.

export type TaskSprintService = {
  list(): Promise<{ sprints: TaskSprint[]; links: TaskSprintLink[] }>;
  add(body: unknown): Promise<{ sprint: TaskSprint } | { problem: SprintProblem | "invalid" }>;
  remove(id: unknown): Promise<"deleted" | "invalid" | "not-found">;
};

const SPRINTS_KEY = "task_sprints";
const LINKS_KEY = "task_sprint_links";
const FIELD_ORDER: SprintField[] = ["name", "startDate", "endDate"];

type StoredSprint = TaskSprint & { key: string };

function storedSprints(stored: unknown[]): StoredSprint[] {
  const sprints: StoredSprint[] = [];
  for (const element of stored) {
    const sprint = readStoredSprint(element);
    if (sprint !== null) sprints.push(sprint);
  }
  return sprints;
}

export type SprintTx = SqlRunner;

export async function standInSprintExists(path: string, sprintId: string): Promise<boolean> {
  return storedSprints(await readStandInList(path, SPRINTS_KEY)).some((sprint) => sprint.id === sprintId);
}

// Called inside the caller's own queued write.
export async function standInSetSprint(path: string, taskId: string, sprintId: string | null): Promise<void> {
  const links = await readStandInList(path, LINKS_KEY);
  const kept = links.filter((element) => !(isObject(element) && element.taskId === taskId));
  if (sprintId !== null) kept.push({ taskId, sprintId });
  const same = kept.length === links.length && kept.every((element, index) => element === links[index]);
  if (!same) await writeStandInList(path, LINKS_KEY, kept);
}

export async function pgSprintExists(tx: SprintTx, sprintId: string): Promise<boolean> {
  return (await query(tx, TASKS_SPRINT_EXISTS_SQL, [sprintId])).length > 0;
}

export async function pgSetSprint(tx: SprintTx, taskId: string, sprintId: string | null): Promise<void> {
  if (sprintId === null) await query(tx, TASKS_SPRINT_CLEAR_SQL, [taskId]);
  else await query(tx, TASKS_SPRINT_SET_SQL, [taskId, sprintId]);
}

function plain(sprint: TaskSprint): TaskSprint {
  return { id: sprint.id, name: sprint.name, startDate: sprint.startDate, endDate: sprint.endDate };
}

function isUniqueViolation(error: unknown): boolean {
  return typeof error === "object" && error !== null && (error as { code?: unknown }).code === "23505";
}

export function createTaskSprintService(): TaskSprintService {
  const serialise = standInWriteQueue();

  return {
    async list() {
      return runTasks("read", async (setting, path) => {
        if (path !== null) {
          const sprints = sortSprints(storedSprints(await readStandInList(path, SPRINTS_KEY)).map(plain));
          const ids = new Set(sprints.map((sprint) => sprint.id));
          const links: TaskSprintLink[] = [];
          for (const element of await readStandInList(path, LINKS_KEY)) {
            const link = readStoredLink(element);
            if (link !== null && ids.has(link.sprintId)) links.push(link);
          }
          return { sprints, links };
        }
        const sql = clientFor(setting);
        const sprintRows = await sql.unsafe<TaskSprint[]>(TASKS_SPRINT_LIST_SQL);
        const linkRows = await sql.unsafe<TaskSprintLink[]>(TASKS_SPRINT_LINKS_SQL);
        return {
          sprints: [...sprintRows].map(plain),
          links: [...linkRows].map((row) => ({ taskId: row.taskId, sprintId: row.sprintId })),
        };
      });
    },

    async add(body) {
      if (
        !isObject(body) ||
        !hasOnlyKeys(body, ["name", "startDate", "endDate"]) ||
        typeof body.name !== "string" ||
        typeof body.startDate !== "string" ||
        typeof body.endDate !== "string"
      ) {
        return { problem: "invalid" };
      }
      const input = { name: body.name, startDate: body.startDate, endDate: body.endDate };
      return runTasks("write", async (setting, path) => {
        const firstProblem = (problems: Partial<Record<SprintField, SprintProblem>>): SprintProblem | undefined => {
          for (const field of FIELD_ORDER) {
            const problem = problems[field];
            if (problem !== undefined) return problem;
          }
          return undefined;
        };
        if (path !== null) {
          return serialise(async () => {
            const stored = storedSprints(await readStandInList(path, SPRINTS_KEY));
            const checked = checkSprintValues(input, stored);
            if (!checked.ok) return { problem: firstProblem(checked.problems) ?? ("invalid" as const) };
            const { name, startDate, endDate } = checked.values;
            const sprint = { id: randomUUID(), name, startDate, endDate };
            const raw = await readStandInList(path, SPRINTS_KEY);
            await writeStandInList(path, SPRINTS_KEY, [...raw, { ...sprint, key: sprintKey(name) }]);
            return { sprint };
          });
        }
        const sql = clientFor(setting);
        const current = await sql.unsafe<TaskSprint[]>(TASKS_SPRINT_LIST_SQL);
        const checked = checkSprintValues(input, current);
        if (!checked.ok) return { problem: firstProblem(checked.problems) ?? ("invalid" as const) };
        const { name, startDate, endDate } = checked.values;
        try {
          const rows = await sql.unsafe<TaskSprint[]>(TASKS_SPRINT_INSERT_SQL, [
            randomUUID(),
            name,
            sprintKey(name),
            startDate,
            endDate,
          ]);
          return { sprint: plain(rows[0]) };
        } catch (error) {
          if (isUniqueViolation(error)) return { problem: "duplicate" as const };
          throw error;
        }
      });
    },

    async remove(id) {
      if (typeof id !== "string" || !LIST_ID_PATTERN.test(id)) return "invalid";
      return runTasks("write", async (setting, path) => {
        if (path !== null) {
          return serialise(async () => {
            const raw = await readStandInList(path, SPRINTS_KEY);
            if (!storedSprints(raw).some((sprint) => sprint.id === id)) return "not-found" as const;
            await writeStandInList(
              path,
              SPRINTS_KEY,
              raw.filter((element) => readStoredSprint(element)?.id !== id),
            );
            const links = await readStandInList(path, LINKS_KEY);
            const kept = links.filter((element) => readStoredLink(element)?.sprintId !== id);
            if (kept.length !== links.length) await writeStandInList(path, LINKS_KEY, kept);
            return "deleted" as const;
          });
        }
        const rows = await clientFor(setting).unsafe<{ id: string }[]>(TASKS_SPRINT_DELETE_SQL, [id]);
        return rows.length === 0 ? ("not-found" as const) : ("deleted" as const);
      });
    },
  };
}
