"use client";

import { useRef, useState } from "react";
import { buildBurndown, burndownToday, type BurndownState } from "@/lib/admin/taskBurndown";
import {
  checkSprintValues,
  SPRINT_MESSAGES,
  sprintField,
  sprintProblemMessage,
  showingText,
  sortSprints,
  tasksInView,
  type SprintValues,
  type TaskSprint,
  type TaskSprintLink,
} from "@/lib/admin/taskSprints";
import { TaskSprintRejected } from "@/lib/admin/taskSprintsClient";
import { sprintsStore, tasksStore, timeStore } from "@/lib/admin/taskStores";
import type { Task } from "@/lib/admin/tasks";
import type { BoardContext } from "./boardTypes";
import type { SprintFormErrors, SprintOutcome } from "./SprintPanel";

type BurndownOpen = { sprintId: string; run: number; state: BurndownState };

// The sprints of the board: which one is shown, the add and delete, and the burndown of the shown one.
export function useBoardSprints(ctx: BoardContext, tasks: Task[]) {
  const { lock, setOpen, setNotice, setFailure, focus } = ctx;
  const [sprints, setSprints] = useState<TaskSprint[]>([]);
  const [sprintLinks, setSprintLinks] = useState<TaskSprintLink[]>([]);
  const [view, setView] = useState<string | null>(null);
  const [burndown, setBurndown] = useState<BurndownOpen | null>(null);
  const burndownRun = useRef(0);
  const burndownButtonRef = useRef<HTMLButtonElement>(null);

  const activeView = view !== null && sprints.some((sprint) => sprint.id === view) ? view : null;
  const activeSprint = activeView === null ? null : (sprints.find((sprint) => sprint.id === activeView) ?? null);
  const viewTasks = tasksInView(tasks, sprintLinks, activeView);
  const viewNote =
    activeSprint === null
      ? SPRINT_MESSAGES.showingAll
      : viewTasks.length === 0
        ? SPRINT_MESSAGES.noTasks
        : showingText(activeSprint.name);

  const sprintTaskCounts: Record<string, number> = {};
  for (const link of sprintLinks) sprintTaskCounts[link.sprintId] = (sprintTaskCounts[link.sprintId] ?? 0) + 1;

  const sprintIdOf = (taskId: string): string => {
    const link = sprintLinks.find((row) => row.taskId === taskId);
    return link !== undefined && sprints.some((sprint) => sprint.id === link.sprintId) ? link.sprintId : "";
  };

  const createSprint = async (values: SprintValues): Promise<SprintOutcome> => {
    const locked: SprintOutcome = { ok: false, errors: {}, message: SPRINT_MESSAGES.saveFailed };
    if (lock.isLocked()) return locked;
    const checked = checkSprintValues(values, sprints);
    if (!checked.ok) {
      const errors: SprintFormErrors = {};
      for (const problem of Object.values(checked.problems)) {
        errors[sprintField(problem)] = sprintProblemMessage(problem);
      }
      return { ok: false, errors, message: undefined };
    }
    return lock.run(async (): Promise<SprintOutcome> => {
      try {
        const sprint = await sprintsStore.add(checked.values);
        if (!lock.isMounted()) return { ok: true };
        setSprints((current) => sortSprints([...current, sprint]));
        setOpen(null);
        setNotice({ kind: "success", text: SPRINT_MESSAGES.added });
        focus({ kind: "add-sprint" });
        return { ok: true };
      } catch (error) {
        if (error instanceof TaskSprintRejected) {
          return {
            ok: false,
            errors: { [sprintField(error.problem)]: sprintProblemMessage(error.problem) },
            message: undefined,
          };
        }
        return locked;
      }
    }, locked);
  };

  const openBurndown = (sprintId: string): void => {
    burndownRun.current += 1;
    const run = burndownRun.current;
    setBurndown({ sprintId, run, state: { status: "loading" } });
    const settle = (state: BurndownState): void => {
      if (!lock.isMounted() || burndownRun.current !== run) return;
      setBurndown({ sprintId, run, state });
    };
    Promise.all([tasksStore.list(), sprintsStore.list(), timeStore.list()])
      .then(([taskList, sprintData, timeData]) => {
        const sprint = sprintData.sprints.find((entry) => entry.id === sprintId);
        const today = burndownToday(timeData.now);
        if (sprint === undefined || today === null) {
          settle({ status: "failed" });
          return;
        }
        settle({ status: "ready", burndown: buildBurndown({ sprint, tasks: taskList, links: sprintData.links, today }) });
      })
      .catch(() => settle({ status: "failed" }));
  };

  const closeBurndown = (): void => {
    burndownRun.current += 1;
    setBurndown(null);
    burndownButtonRef.current?.focus();
  };

  const showView = (id: string | null): void => {
    burndownRun.current += 1;
    setBurndown(null);
    setView(id);
  };

  const deleteSprint = (id: string): Promise<void> =>
    lock.run(async () => {
      setFailure("sprintDelete", false);
      try {
        await sprintsStore.remove(id);
        if (!lock.isMounted()) return;
        setSprints((current) => current.filter((sprint) => sprint.id !== id));
        setSprintLinks((current) => current.filter((link) => link.sprintId !== id));
        setView((current) => (current === id ? null : current));
        if (burndown !== null && burndown.sprintId === id) {
          burndownRun.current += 1;
          setBurndown(null);
        }
        setOpen(null);
        setNotice({ kind: "success", text: SPRINT_MESSAGES.deleted });
        focus({ kind: "add-sprint" });
      } catch {
        if (lock.isMounted()) setFailure("sprintDelete", true);
      }
    });

  return {
    sprints,
    setSprints,
    sprintLinks,
    setSprintLinks,
    activeView,
    activeSprint,
    viewTasks,
    viewNote,
    sprintTaskCounts,
    sprintIdOf,
    burndown,
    burndownButtonRef,
    createSprint,
    openBurndown,
    closeBurndown,
    showView,
    deleteSprint,
  };
}
