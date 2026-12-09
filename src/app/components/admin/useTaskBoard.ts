"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  checkColumnName,
  columnProblemMessage,
  TASK_COLUMN_MESSAGES,
  type TaskColumn,
} from "@/lib/admin/taskColumns";
import { TaskColumnHasTasks, TaskColumnRejected } from "@/lib/admin/taskColumnsClient";
import { tagProblemMessage, TAG_MESSAGES, type TagColour, type TaskTag, type TaskTagLink } from "@/lib/admin/taskTags";
import { TaskTagRejected } from "@/lib/admin/taskTagsClient";
import {
  checkTaskValues,
  pointsFromText,
  problemField,
  TASK_MESSAGES,
  taskProblemMessage,
  toTaskValues,
  type Task,
  type TaskFormValues,
  type TaskValues,
} from "@/lib/admin/tasks";
import type { ActiveRepeat, TaskRepeat } from "@/lib/admin/taskRepeat";
import { TaskRejected } from "@/lib/admin/tasksClient";
import { applyMove, TASK_MOVE_MESSAGES, type TaskMove } from "@/lib/admin/taskMove";
import { sortSprints, translateMove } from "@/lib/admin/taskSprints";
import {
  checklistStore,
  columnsStore,
  doneStore,
  linksStore,
  moveStore,
  notesStore,
  repeatsStore,
  sprintsStore,
  tagsStore,
  tasksStore,
  timeStore,
} from "@/lib/admin/taskStores";
import { dueState } from "@/lib/admin/taskDue";
import { burndownToday } from "@/lib/admin/taskBurndown";
import { effectiveFilters, filterTasks, NO_FILTERS, type FilterValues } from "@/lib/admin/taskFilter";
import { NO_FAILURES, openTaskId, type BoardContext, type BoardOpen, type FailureKey, type Failures, type NoticeState } from "./boardTypes";
import type { TaskFormErrors } from "./TaskForm";
import { useBoardFocus } from "./useBoardFocus";
import { useBoardSprints } from "./useBoardSprints";
import { useLockedAction } from "./useLockedAction";
import { useTaskDetailData } from "./useTaskDetailData";

type TagOutcome = { ok: true; tag: TaskTag } | { ok: false; message: string };
type SimpleOutcome = { ok: true } | { ok: false; message: string };

// Everything the Tasks board knows and does: the data it loads, what is open, and the actions that change either.
export function useTaskBoard(wantedTaskId: string | null) {
  const lock = useLockedAction();
  const { busy, isMounted } = lock;
  const wantedRef = useRef(wantedTaskId);
  const [columns, setColumns] = useState<TaskColumn[] | null>(null);
  const [tasks, setTasks] = useState<Task[]>([]);
  const [tags, setTags] = useState<TaskTag[]>([]);
  const [links, setLinks] = useState<TaskTagLink[]>([]);
  const [repeats, setRepeats] = useState<Array<{ taskId: string; period: ActiveRepeat }>>([]);
  const [filters, setFilters] = useState<FilterValues>(NO_FILTERS);
  const [taskErrors, setTaskErrors] = useState<TaskFormErrors>({});
  const [loadFailed, setLoadFailed] = useState(false);
  const [notice, setNotice] = useState<NoticeState>(null);
  const [open, setOpen] = useState<BoardOpen>(null);
  const [formMessage, setFormMessage] = useState<string | undefined>(undefined);
  const [failed, setFailed] = useState<Failures>(NO_FAILURES);
  const [doneColumnId, setDoneColumnId] = useState<string | null>(null);
  const [dueToday, setDueToday] = useState<string | null>(null);
  const [manageOpen, setManageOpen] = useState(false);
  const confirmRef = useRef<HTMLDivElement>(null);

  const focus = useBoardFocus(open, busy);
  const setFailure = useCallback((key: FailureKey, value: boolean): void => {
    setFailed((current) => (current[key] === value ? current : { ...current, [key]: value }));
  }, []);
  const ctx: BoardContext = { lock, setOpen, setNotice, setFailure, focus: focus.request };
  const sprint = useBoardSprints(ctx, tasks);
  const detail = useTaskDetailData(lock, () => {
    setNotice(null);
    setFailure("move", false);
  });
  const { setSprints, setSprintLinks } = sprint;
  const { hydrate } = detail;

  const activeFilters = effectiveFilters(filters, tags);
  const shownTasks = filterTasks(sprint.viewTasks, activeFilters, {
    links,
    isOverdue: (task) => dueState(task, doneColumnId, dueToday) === "overdue",
  });

  useEffect(() => {
    Promise.all([
      columnsStore.list().then(async (columnList) => ({ columnList, doneId: await doneStore.get() })),
      tasksStore.list(),
      tagsStore.list(),
      checklistStore.list(),
      notesStore.list(),
      timeStore.list(),
      repeatsStore.list(),
      sprintsStore.list(),
      linksStore.list().catch(() => null),
    ])
      .then(([{ columnList: list, doneId }, taskList, tagData, itemList, noteList, timeData, repeatList, sprintData, linkList]) => {
        if (!isMounted()) return;
        setTasks(taskList);
        setTags(tagData.tags);
        setLinks(tagData.links);
        hydrate({ items: itemList, notes: noteList, time: timeData, links: linkList });
        setRepeats(repeatList);
        setSprints(sortSprints(sprintData.sprints));
        setSprintLinks(sprintData.links);
        setDoneColumnId(doneId);
        setDueToday(burndownToday(timeData.now));
        const wanted = wantedRef.current;
        if (wanted !== null && taskList.some((task) => task.id === wanted)) setOpen({ kind: "task", id: wanted, editing: false });
        setColumns(list);
      })
      .catch(() => {
        if (isMounted()) setLoadFailed(true);
      });
  }, [isMounted, hydrate, setSprints, setSprintLinks]);

  // A delete confirmation closes on Escape or a press outside it, unless a request is running.
  const confirmingId = open?.kind === "delete" ? open.id : null;
  const { request: requestFocus } = focus;
  useEffect(() => {
    if (confirmingId === null) return;
    const close = (): void => {
      setFailure("delete", false);
      setOpen({ kind: "task", id: confirmingId, editing: false });
    };
    const onKey = (event: KeyboardEvent): void => {
      if (event.key !== "Escape" || busy) return;
      requestFocus({ kind: "delete" });
      close();
    };
    const onPointer = (event: PointerEvent): void => {
      if (busy) return;
      const group = confirmRef.current;
      if (group !== null && event.target instanceof Node && group.contains(event.target)) return;
      requestFocus(null);
      close();
    };
    document.addEventListener("keydown", onKey);
    document.addEventListener("pointerdown", onPointer);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("pointerdown", onPointer);
    };
  }, [confirmingId, busy, setFailure, requestFocus]);

  const start = (next: BoardOpen): void => {
    setFailed(NO_FAILURES);
    setNotice(null);
    setFormMessage(undefined);
    setTaskErrors({});
    setManageOpen(false);
    setOpen(next);
  };

  const changeFilters = (next: FilterValues): void => {
    setFilters(next);
    if (openTaskId(open) !== null) {
      setOpen(null);
      setFailure("delete", false);
      setFormMessage(undefined);
      setTaskErrors({});
    }
  };

  // Manage tags sits beside an opened task's details: opening it keeps them, and closes any form.
  const toggleManage = (): void => {
    if (manageOpen) {
      setManageOpen(false);
      return;
    }
    setFailure("delete", false);
    setNotice(null);
    setFailure("move", false);
    setFormMessage(undefined);
    setTaskErrors({});
    setOpen((current) => (current?.kind === "task" && !current.editing ? current : null));
    setManageOpen(true);
  };

  const repeatOf = (taskId: string): TaskRepeat => repeats.find((row) => row.taskId === taskId)?.period ?? "none";

  const setRepeatOf = (taskId: string, period: TaskRepeat): void => {
    setRepeats((current) => {
      const rest = current.filter((row) => row.taskId !== taskId);
      return period === "none" ? rest : [...rest, { taskId, period }];
    });
  };

  const succeed = (text: string): void => {
    setFailure("move", false);
    setNotice({ kind: "success", text });
  };

  const refreshAfterCopy = (): void => {
    Promise.all([tagsStore.list(), checklistStore.list(), repeatsStore.list(), linksStore.list().catch(() => null)])
      .then(([tagData, itemList, repeatList, linkList]) => {
        if (!isMounted()) return;
        if (linkList !== null) detail.setTaskLinks(linkList);
        setTags(tagData.tags);
        setLinks(tagData.links);
        detail.setItems(itemList);
        setRepeats(repeatList);
      })
      .catch(() => {});
  };

  const saveTask = async (
    values: TaskFormValues,
    target: { kind: "add"; columnId: string } | { kind: "change"; id: string },
  ): Promise<void> => {
    if (lock.isLocked()) return;
    setFormMessage(undefined);
    setTaskErrors({});
    const pointsRead = pointsFromText(values.points);
    const checked = checkTaskValues(toTaskValues(values));
    if (!checked.ok || !pointsRead.ok) {
      const next: TaskFormErrors = {};
      if (!checked.ok) {
        for (const problem of Object.values(checked.problems)) {
          next[problemField(problem)] = taskProblemMessage(problem);
        }
      }
      if (!pointsRead.ok) next.points = taskProblemMessage("points-invalid");
      setTaskErrors(next);
      return;
    }
    await lock.run(async () => {
      try {
        if (target.kind === "add") {
          const sent: TaskValues = toTaskValues(values);
          if (values.repeats !== "none") sent.repeats = values.repeats;
          if (values.sprintId !== "") sent.sprintId = values.sprintId;
          const task = await tasksStore.add(target.columnId, sent);
          if (!isMounted()) return;
          setRepeatOf(task.id, values.repeats);
          if (values.sprintId !== "") {
            setSprintLinks((current) => [...current, { taskId: task.id, sprintId: values.sprintId }]);
          }
          setTasks((current) => [...current, task]);
          setOpen(null);
          succeed(TASK_MESSAGES.added);
        } else {
          const sent: TaskValues = toTaskValues(values);
          if (values.repeats !== repeatOf(target.id)) sent.repeats = values.repeats;
          const sprintChanged = values.sprintId !== sprint.sprintIdOf(target.id);
          if (sprintChanged) sent.sprintId = values.sprintId === "" ? null : values.sprintId;
          const task = await tasksStore.change(target.id, sent);
          if (!isMounted()) return;
          setRepeatOf(task.id, values.repeats);
          setTasks((current) => current.map((item) => (item.id === task.id ? task : item)));
          if (sprintChanged) {
            setSprintLinks((current) => {
              const rest = current.filter((link) => link.taskId !== task.id);
              return values.sprintId === "" ? rest : [...rest, { taskId: task.id, sprintId: values.sprintId }];
            });
          }
          setOpen(
            sprint.activeView !== null && values.sprintId !== sprint.activeView
              ? null
              : { kind: "task", id: task.id, editing: false },
          );
          succeed(TASK_MESSAGES.saved);
        }
      } catch (error) {
        if (!isMounted()) return;
        if (error instanceof TaskRejected) {
          setTaskErrors({ [problemField(error.problem)]: taskProblemMessage(error.problem) });
        } else {
          setFormMessage(TASK_MESSAGES.saveFailed);
        }
      }
    });
  };

  const saveColumn = async (typed: string, selfId: string | undefined): Promise<void> => {
    if (columns === null || lock.isLocked()) return;
    const checked = checkColumnName(typed, columns, selfId);
    if (!checked.ok) {
      setFormMessage(columnProblemMessage(checked.problem));
      return;
    }
    await lock.run(async () => {
      setFormMessage(undefined);
      try {
        if (selfId === undefined) {
          const column = await columnsStore.add(checked.name);
          if (!isMounted()) return;
          setColumns((current) => [...(current ?? []), column]);
          succeed(TASK_COLUMN_MESSAGES.added);
        } else {
          const column = await columnsStore.rename(selfId, checked.name);
          if (!isMounted()) return;
          setColumns((current) => (current ?? []).map((item) => (item.id === selfId ? column : item)));
          succeed(TASK_COLUMN_MESSAGES.renamed);
        }
        setOpen(null);
      } catch (error) {
        if (!isMounted()) return;
        setFormMessage(
          error instanceof TaskColumnRejected ? columnProblemMessage(error.problem) : TASK_COLUMN_MESSAGES.saveFailed,
        );
      }
    });
  };

  const confirmRemove = (id: string): Promise<void> =>
    lock.run(async () => {
      try {
        await columnsStore.remove(id);
        if (!isMounted()) return;
        setColumns((current) => (current ?? []).filter((item) => item.id !== id));
        setOpen(null);
        succeed(TASK_COLUMN_MESSAGES.removed);
      } catch (error) {
        if (!isMounted()) return;
        setOpen(null);
        setFailure("move", false);
        setNotice({
          kind: "alert",
          text: error instanceof TaskColumnHasTasks ? TASK_COLUMN_MESSAGES.hasTasks : TASK_COLUMN_MESSAGES.removeFailed,
        });
      }
    });

  const createTag = (name: string, colour: TagColour): Promise<TagOutcome> => {
    const locked: TagOutcome = { ok: false, message: TAG_MESSAGES.saveFailed };
    return lock.run(async (): Promise<TagOutcome> => {
      try {
        const tag = await tagsStore.add(name, colour);
        if (isMounted()) {
          setTags((current) => [...current, tag]);
          succeed(TAG_MESSAGES.created);
        }
        return { ok: true, tag };
      } catch (error) {
        return {
          ok: false,
          message: error instanceof TaskTagRejected ? tagProblemMessage(error.problem) : TAG_MESSAGES.saveFailed,
        };
      }
    }, locked);
  };

  const changeTag = (id: string, name: string, colour: TagColour): Promise<SimpleOutcome> =>
    lock.run(
      async (): Promise<SimpleOutcome> => {
        try {
          const tag = await tagsStore.change(id, name, colour);
          if (isMounted()) {
            setTags((current) => current.map((item) => (item.id === tag.id ? tag : item)));
            succeed(TAG_MESSAGES.saved);
          }
          return { ok: true };
        } catch (error) {
          return {
            ok: false,
            message: error instanceof TaskTagRejected ? tagProblemMessage(error.problem) : TAG_MESSAGES.saveFailed,
          };
        }
      },
      { ok: false, message: TAG_MESSAGES.saveFailed },
    );

  const deleteTag = (id: string): Promise<SimpleOutcome> =>
    lock.run(
      async (): Promise<SimpleOutcome> => {
        try {
          await tagsStore.remove(id);
          if (isMounted()) {
            setTags((current) => current.filter((item) => item.id !== id));
            setLinks((current) => current.filter((link) => link.tagId !== id));
            succeed(TAG_MESSAGES.deleted);
          }
          return { ok: true };
        } catch {
          return { ok: false, message: TAG_MESSAGES.deleteFailed };
        }
      },
      { ok: false, message: TAG_MESSAGES.deleteFailed },
    );

  const saveTaskTags = async (taskId: string, tagIds: string[]): Promise<void> => {
    await lock.run(async () => {
      setFormMessage(undefined);
      try {
        const saved = await tagsStore.setForTask(taskId, tagIds);
        if (!isMounted()) return;
        focus.request({ kind: "edit-tags" });
        setLinks((current) => [
          ...current.filter((link) => link.taskId !== taskId),
          ...saved.map((tagId) => ({ taskId, tagId })),
        ]);
        setOpen({ kind: "task", id: taskId, editing: false });
        succeed(TAG_MESSAGES.tasksSaved);
      } catch {
        if (isMounted()) setFormMessage(TAG_MESSAGES.saveFailed);
      }
    });
  };

  const moveTask = async (requested: TaskMove, source: "drag" | "controls"): Promise<void> => {
    if (lock.isLocked()) return;
    const move = translateMove(tasks, shownTasks, requested);
    const result = applyMove(tasks, move);
    if (!result.ok || !result.changed) return;
    const previous = tasks;
    await lock.run(async () => {
      setNotice(null);
      setFailure("move", false);
      setFailure("done", false);
      if (source === "controls") focus.request({ kind: "move-to" });
      setTasks(result.tasks);
      try {
        const saved = await moveStore.move(move);
        if (!isMounted()) return;
        setTasks(saved);
        setNotice({ kind: "success", text: TASK_MOVE_MESSAGES.moved });
        if (saved.some((task) => !previous.some((old) => old.id === task.id))) refreshAfterCopy();
      } catch {
        if (!isMounted()) return;
        setTasks(previous);
        setFailure("move", true);
      }
    });
  };

  const markDone = (columnId: string | null, clicked: string): Promise<void> =>
    lock.run(async () => {
      setFailure("done", false);
      setNotice(null);
      setFailure("move", false);
      try {
        const saved = await doneStore.set(columnId);
        if (!isMounted()) return;
        setDoneColumnId(saved.doneColumnId);
        setTasks(saved.tasks);
        setNotice({ kind: "success", text: TASK_COLUMN_MESSAGES.doneSaved });
      } catch {
        if (isMounted()) setFailure("done", true);
      } finally {
        focus.request({ kind: "done", columnId: clicked });
      }
    });

  const cancelDelete = (taskId: string): void => {
    focus.request({ kind: "delete" });
    setFailure("delete", false);
    setOpen({ kind: "task", id: taskId, editing: false });
  };

  const confirmDelete = (task: Task): Promise<void> =>
    lock.run(async () => {
      setFailure("delete", false);
      try {
        await tasksStore.remove(task.id);
        if (!isMounted()) return;
        focus.request({ kind: "add-task", columnId: task.columnId });
        setTasks((current) => current.filter((item) => item.id !== task.id));
        setLinks((current) => current.filter((link) => link.taskId !== task.id));
        setSprintLinks((current) => current.filter((link) => link.taskId !== task.id));
        detail.forgetTask(task.id);
        setOpen(null);
        succeed(TASK_MESSAGES.deleted);
      } catch {
        if (isMounted()) setFailure("delete", true);
      }
    });

  return {
    busy,
    columns,
    tasks,
    shownTasks,
    viewTotal: sprint.viewTasks.length,
    tags,
    links,
    loadFailed,
    notice,
    open,
    formMessage,
    taskErrors,
    failed,
    doneColumnId,
    dueToday,
    manageOpen,
    activeFilters,
    focus,
    confirmRef,
    sprint,
    detail,
    start,
    changeFilters,
    toggleManage,
    repeatOf,
    saveTask,
    saveColumn,
    confirmRemove,
    createTag,
    changeTag,
    deleteTag,
    saveTaskTags,
    moveTask,
    markDone,
    confirmDelete,
    cancelDelete,
  };
}

export type TaskBoardModel = ReturnType<typeof useTaskBoard>;
