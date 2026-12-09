"use client";

import { useEffect, useId, useRef, useState } from "react";
import { LIST_MESSAGES } from "@/lib/admin/list";
import {
  checkColumnName,
  columnProblemMessage,
  columnRemoveQuestion,
  CLEAR_DONE_LABEL,
  DONE_COLUMN_LABEL,
  MARK_DONE_LABEL,
  TASK_COLUMN_MESSAGES,
  type TaskColumn,
} from "@/lib/admin/taskColumns";
import { createHttpTaskColumnsStore, TaskColumnHasTasks, TaskColumnRejected } from "@/lib/admin/taskColumnsClient";
import { createHttpTaskDoneColumnStore } from "@/lib/admin/taskDoneColumnClient";
import {
  tagProblemMessage,
  TAG_MESSAGES,
  tagsOfTask,
  type TagColour,
  type TaskTag,
  type TaskTagLink,
} from "@/lib/admin/taskTags";
import { createHttpTaskTagsStore, TaskTagRejected } from "@/lib/admin/taskTagsClient";
import {
  CHECKLIST_MESSAGES,
  checklistCount,
  checklistProblemMessage,
  itemsOfTask,
  type ChecklistItem,
} from "@/lib/admin/taskChecklist";
import { createHttpTaskChecklistStore, TaskChecklistRejected } from "@/lib/admin/taskChecklistClient";
import { NOTE_MESSAGES, noteProblemMessage, notesOfTask, type TaskNote } from "@/lib/admin/taskNotes";
import { createHttpTaskNotesStore, TaskNotesRejected } from "@/lib/admin/taskNotesClient";
import {
  TIME_MESSAGES,
  entriesOfTask,
  placeEntry,
  timeProblemMessage,
  timerOfTask,
  totalMinutes,
  type TaskTimer,
  type TimeClock,
  type TimeEntry,
} from "@/lib/admin/taskTime";
import { createHttpTaskTimeStore, TaskTimeRejected } from "@/lib/admin/taskTimeClient";
import { formatDay } from "@/lib/admin/calendar";
import {
  checkTaskValues,
  columnPoints,
  DEFAULT_PRIORITY,
  fromTask,
  pointsFromText,
  pointsText,
  PRIORITY_LABELS,
  problemField,
  TASK_MESSAGES,
  taskDeleteQuestion,
  taskProblemMessage,
  toTaskValues,
  type Task,
  type TaskFormValues,
  type TaskValues,
} from "@/lib/admin/tasks";
import { createHttpTaskRepeatsStore } from "@/lib/admin/taskRepeatsClient";
import type { ActiveRepeat, TaskRepeat } from "@/lib/admin/taskRepeat";
import { createHttpTasksStore, TaskRejected } from "@/lib/admin/tasksClient";
import { applyMove, columnTasks, placeOf, TASK_MOVE_MESSAGES, type TaskMove } from "@/lib/admin/taskMove";
import { createHttpTaskMoveStore } from "@/lib/admin/taskMoveClient";
import {
  checkSprintValues,
  SPRINT_MESSAGES,
  sprintField,
  sprintProblemMessage,
  sortSprints,
  sprintOfTask,
  showingText,
  tasksInView,
  translateMove,
  type SprintValues,
  type TaskSprint,
  type TaskSprintLink,
} from "@/lib/admin/taskSprints";
import { createHttpTaskSprintsStore, TaskSprintRejected } from "@/lib/admin/taskSprintsClient";
import { duplicateMessage, LINK_MESSAGES, linkCountOf, linksOfTask, type LinkChoice, type TaskLink } from "@/lib/admin/taskLinks";
import { createHttpTaskLinksStore, TaskLinksRejected } from "@/lib/admin/taskLinksClient";
import { buttonStyle, errorStyle, fieldProps, FieldError, inputStyle, labelStyle, Notice } from "./formParts";
import BurndownPanel from "./BurndownPanel";
import { dueState } from "@/lib/admin/taskDue";
import { buildBurndown, burndownToday, type BurndownState } from "@/lib/admin/taskBurndown";
import SprintPanel, { type SprintFormErrors, type SprintOutcome } from "./SprintPanel";
import TagManager from "./TagManager";
import BoardDnd, { ColumnItem, SortableCard } from "./BoardDnd";
import TaskDetails from "./TaskDetails";
import TaskFilters from "./TaskFilters";
import { effectiveFilters, filterTasks, NO_FILTERS, type FilterValues } from "@/lib/admin/taskFilter";
import TaskTagsEditor from "./TaskTagsEditor";
import TaskForm, { type TaskFormErrors } from "./TaskForm";
import { summariseMyTasks, type MyTasksSummary } from "@/lib/admin/taskOverview";
import styles from "./taskBoard.module.css";

const store = createHttpTaskColumnsStore();
const doneStore = createHttpTaskDoneColumnStore();
const tasksStore = createHttpTasksStore();
const tagsStore = createHttpTaskTagsStore();
const checklistStore = createHttpTaskChecklistStore();
const notesStore = createHttpTaskNotesStore();
const timeStore = createHttpTaskTimeStore();
const moveStore = createHttpTaskMoveStore();
const repeatsStore = createHttpTaskRepeatsStore();
const sprintsStore = createHttpTaskSprintsStore();
const linksStore = createHttpTaskLinksStore();

// The My tasks card reads the tasks and the clock together, and the columns only when a task exists.
export async function loadMyTasks(): Promise<MyTasksSummary> {
  const [tasks, timeData] = await Promise.all([tasksStore.list(), timeStore.list()]);
  const today = burndownToday(timeData.now);
  if (today === null) throw new Error("clock unreadable");
  const columns = tasks.length === 0 ? [] : await store.list();
  return summariseMyTasks({
    tasks,
    columns,
    today,
    isOverdue: (task) => dueState(task, null, today) === "overdue",
  });
}

const NEW_TASK: TaskFormValues = { title: "", description: "", priority: DEFAULT_PRIORITY, dueDate: "", points: "", repeats: "none", sprintId: "" };

type NoticeState = { kind: "success" | "alert"; text: string } | null;
type Open =
  | { kind: "add" }
  | { kind: "rename"; id: string }
  | { kind: "remove"; id: string }
  | { kind: "add-task"; columnId: string }
  | { kind: "task"; id: string; editing: boolean }
  | { kind: "delete"; id: string }
  | { kind: "task-tags"; id: string }
  | { kind: "add-sprint" }
  | { kind: "delete-sprint"; id: string }
  | null;

function NameForm(props: {
  initial: string;
  busy: boolean;
  message: string | undefined;
  onSubmit: (typed: string) => void;
  onCancel: () => void;
}): React.JSX.Element {
  const [typed, setTyped] = useState(props.initial);
  const fieldId = useId();
  const errorId = useId();
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  return (
    <form
      noValidate
      className={styles.form}
      onSubmit={(event) => {
        event.preventDefault();
        props.onSubmit(typed);
      }}
    >
      <label htmlFor={fieldId} className={styles.label} style={labelStyle}>
        Column name
      </label>
      <FieldError id={errorId} text={props.message} />
      <input
        ref={inputRef}
        id={fieldId}
        type="text"
        className={styles.input}
        style={inputStyle}
        value={typed}
        onChange={(event) => setTyped(event.target.value)}
        {...fieldProps(errorId, props.message)}
      />
      <div className={styles.actions}>
        <button type="submit" style={buttonStyle} disabled={props.busy}>
          Save
        </button>
        <button type="button" style={buttonStyle} onClick={props.onCancel}>
          {LIST_MESSAGES.cancel}
        </button>
      </div>
    </form>
  );
}

export default function TaskBoard(props: {
  onOpenNote: (id: string) => void;
  onOpenPost: (slug: string) => void;
  openTaskId?: string | null;
}): React.JSX.Element {
  const openTaskIdRef = useRef(props.openTaskId ?? null);
  const [columns, setColumns] = useState<TaskColumn[] | null>(null);
  const [tasks, setTasks] = useState<Task[]>([]);
  const [tags, setTags] = useState<TaskTag[]>([]);
  const [links, setLinks] = useState<TaskTagLink[]>([]);
  const [taskLinks, setTaskLinks] = useState<TaskLink[] | "failed">([]);
  const [items, setItems] = useState<ChecklistItem[]>([]);
  const [repeats, setRepeats] = useState<Array<{ taskId: string; period: ActiveRepeat }>>([]);
  const [notes, setNotes] = useState<TaskNote[]>([]);
  const [timeEntries, setTimeEntries] = useState<TimeEntry[]>([]);
  const [sprints, setSprints] = useState<TaskSprint[]>([]);
  const [sprintLinks, setSprintLinks] = useState<TaskSprintLink[]>([]);
  const [sprintDeleteFailed, setSprintDeleteFailed] = useState(false);
  const [view, setView] = useState<string | null>(null);
  const activeView = view !== null && sprints.some((sprint) => sprint.id === view) ? view : null;
  const [filters, setFilters] = useState<FilterValues>(NO_FILTERS);
  const [timers, setTimers] = useState<TaskTimer[]>([]);
  const [clock, setClock] = useState<TimeClock>(() => {
    const n = Date.now();
    return { serverMs: n, clientMs: n };
  });
  const [taskErrors, setTaskErrors] = useState<TaskFormErrors>({});
  const [loadFailed, setLoadFailed] = useState(false);
  const [notice, setNotice] = useState<NoticeState>(null);
  const [open, setOpen] = useState<Open>(null);
  const [formMessage, setFormMessage] = useState<string | undefined>(undefined);
  const [busy, setBusy] = useState(false);
  const lockRef = useRef(false);
  const mountedRef = useRef(false);
  const [deleteFailed, setDeleteFailed] = useState(false);
  const [moveFailed, setMoveFailed] = useState(false);
  const [doneColumnId, setDoneColumnId] = useState<string | null>(null);
  const [dueToday, setDueToday] = useState<string | null>(null);
  const viewTasks = tasksInView(tasks, sprintLinks, activeView);
  const activeFilters = effectiveFilters(filters, tags);
  const shownTasks = filterTasks(viewTasks, activeFilters, {
    links,
    isOverdue: (task) => dueState(task, doneColumnId, dueToday) === "overdue",
  });
  const activeSprint = activeView === null ? null : (sprints.find((sprint) => sprint.id === activeView) ?? null);
  const viewNote =
    activeSprint === null
      ? SPRINT_MESSAGES.showingAll
      : viewTasks.length === 0
        ? SPRINT_MESSAGES.noTasks
        : showingText(activeSprint.name);
  const [doneFailed, setDoneFailed] = useState(false);
  const [manageOpen, setManageOpen] = useState(false);
  const deleteRef = useRef<HTMLButtonElement>(null);
  const cancelRef = useRef<HTMLButtonElement>(null);
  const editTagsRef = useRef<HTMLButtonElement>(null);
  const moveToRef = useRef<HTMLButtonElement>(null);
  const confirmRef = useRef<HTMLDivElement>(null);
  const addSprintRef = useRef<HTMLButtonElement>(null);
  const burndownRun = useRef(0);
  const burndownButtonRef = useRef<HTMLButtonElement>(null);
  const [burndown, setBurndown] = useState<{ sprintId: string; run: number; state: BurndownState } | null>(null);
  const addTaskRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  const doneRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  // Where focus goes once the render that needs it has settled: "cancel", "delete" or a column id.
  const pendingFocusRef = useRef<string | null>(null);

  useEffect(() => {
    mountedRef.current = true;
    Promise.all([store.list().then(async (columnList) => ({ columnList, doneId: await doneStore.get() })), tasksStore.list(), tagsStore.list(), checklistStore.list(), notesStore.list(), timeStore.list(), repeatsStore.list(), sprintsStore.list(), linksStore.list().catch(() => "failed" as const)])
      .then(([{ columnList: list, doneId }, taskList, tagData, itemList, noteList, timeData, repeatList, sprintData, linkList]) => {
        if (!mountedRef.current) return;
        setTasks(taskList);
        setTags(tagData.tags);
        setLinks(tagData.links);
        setTaskLinks(linkList);
        setItems(itemList);
        setRepeats(repeatList);
        setSprints(sortSprints(sprintData.sprints));
        setSprintLinks(sprintData.links);
        setNotes(noteList);
        setTimeEntries(timeData.entries);
        setTimers(timeData.timers);
        setClock({ serverMs: Date.parse(timeData.now), clientMs: Date.now() });
        setDoneColumnId(doneId);
        setDueToday(burndownToday(timeData.now));
        const wanted = openTaskIdRef.current;
        if (wanted !== null && taskList.some((task) => task.id === wanted)) setOpen({ kind: "task", id: wanted, editing: false });
        setColumns(list);
      })
      .catch(() => {
        if (mountedRef.current) setLoadFailed(true);
      });
    return () => {
      mountedRef.current = false;
    };
  }, []);

  // Focus moves through refs after a render in which the target exists and is enabled.
  useEffect(() => {
    const target = pendingFocusRef.current;
    if (target === null || busy) return;
    if (target === "cancel") {
      if (open?.kind !== "delete" || cancelRef.current === null) return;
      cancelRef.current.focus();
    } else if (target === "add-sprint") {
      if (open?.kind === "add-sprint" || open?.kind === "delete-sprint" || addSprintRef.current === null) return;
      if (addSprintRef.current.disabled) return;
      addSprintRef.current.focus();
    } else if (target === "edit-tags") {
      if (open?.kind !== "task" || editTagsRef.current === null) return;
      editTagsRef.current.focus();
    } else if (target === "move-to") {
      if (open?.kind !== "task") {
        pendingFocusRef.current = null;
        return;
      }
      if (moveToRef.current === null) return;
      moveToRef.current.focus();
    } else if (target === "delete") {
      if (open?.kind === "delete" || deleteRef.current === null) return;
      deleteRef.current.focus();
    } else if (target.startsWith("done:")) {
      doneRefs.current[target.slice(5)]?.focus();
    } else {
      if (open?.kind === "delete") return;
      addTaskRefs.current[target]?.focus();
    }
    pendingFocusRef.current = null;
  });

  const openDeleteId = open?.kind === "delete" ? open.id : null;
  useEffect(() => {
    if (openDeleteId === null) return;
    const close = (): void => {
      setDeleteFailed(false);
      setOpen({ kind: "task", id: openDeleteId, editing: false });
    };
    const onKey = (event: KeyboardEvent): void => {
      if (event.key !== "Escape" || busy) return;
      pendingFocusRef.current = "delete";
      close();
    };
    const onPointer = (event: PointerEvent): void => {
      if (busy) return;
      const group = confirmRef.current;
      if (group !== null && event.target instanceof Node && group.contains(event.target)) return;
      pendingFocusRef.current = null;
      close();
    };
    document.addEventListener("keydown", onKey);
    document.addEventListener("pointerdown", onPointer);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("pointerdown", onPointer);
    };
  }, [openDeleteId, busy]);

  const start = (next: Open): void => {
    setDeleteFailed(false);
    setSprintDeleteFailed(false);
    setDoneFailed(false);
    setNotice(null);
    setMoveFailed(false);
    setFormMessage(undefined);
    setTaskErrors({});
    setManageOpen(false);
    setOpen(next);
  };

  const changeFilters = (next: FilterValues): void => {
    setFilters(next);
    if (open?.kind === "task" || open?.kind === "delete" || open?.kind === "task-tags") {
      setOpen(null);
      setDeleteFailed(false);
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
    setDeleteFailed(false);
    setNotice(null);
    setMoveFailed(false);
    setFormMessage(undefined);
    setTaskErrors({});
    setOpen((current) => (current?.kind === "task" && !current.editing ? current : null));
    setManageOpen(true);
  };

  const repeatOf = (taskId: string): TaskRepeat => repeats.find((row) => row.taskId === taskId)?.period ?? "none";

  const sprintIdOf = (taskId: string): string => {
    const link = sprintLinks.find((row) => row.taskId === taskId);
    return link !== undefined && sprints.some((sprint) => sprint.id === link.sprintId) ? link.sprintId : "";
  };

  const setRepeatOf = (taskId: string, period: TaskRepeat): void => {
    setRepeats((current) => {
      const rest = current.filter((row) => row.taskId !== taskId);
      return period === "none" ? rest : [...rest, { taskId, period }];
    });
  };

  const refreshAfterCopy = (): void => {
    Promise.all([tagsStore.list(), checklistStore.list(), repeatsStore.list(), linksStore.list().catch(() => null)])
      .then(([tagData, itemList, repeatList, linkList]) => {
        if (!mountedRef.current) return;
        if (linkList !== null) setTaskLinks(linkList);
        setTags(tagData.tags);
        setLinks(tagData.links);
        setItems(itemList);
        setRepeats(repeatList);
      })
      .catch(() => {});
  };

  const saveTask = async (
    values: TaskFormValues,
    target: { kind: "add"; columnId: string } | { kind: "change"; id: string },
  ): Promise<void> => {
    if (lockRef.current) return;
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
    lockRef.current = true;
    setBusy(true);
    try {
      if (target.kind === "add") {
        const sent: TaskValues = toTaskValues(values);
        if (values.repeats !== "none") sent.repeats = values.repeats;
        if (values.sprintId !== "") sent.sprintId = values.sprintId;
        const task = await tasksStore.add(target.columnId, sent);
        if (!mountedRef.current) return;
        setRepeatOf(task.id, values.repeats);
        if (values.sprintId !== "") {
          setSprintLinks((current) => [...current, { taskId: task.id, sprintId: values.sprintId }]);
        }
        setTasks((current) => [...current, task]);
        setOpen(null);
        setMoveFailed(false);
        setNotice({ kind: "success", text: TASK_MESSAGES.added });
      } else {
        const sent: TaskValues = toTaskValues(values);
        if (values.repeats !== repeatOf(target.id)) sent.repeats = values.repeats;
        const sprintChanged = values.sprintId !== sprintIdOf(target.id);
        if (sprintChanged) sent.sprintId = values.sprintId === "" ? null : values.sprintId;
        const task = await tasksStore.change(target.id, sent);
        if (!mountedRef.current) return;
        setRepeatOf(task.id, values.repeats);
        setTasks((current) => current.map((item) => (item.id === task.id ? task : item)));
        if (sprintChanged) {
          setSprintLinks((current) => {
            const rest = current.filter((link) => link.taskId !== task.id);
            return values.sprintId === "" ? rest : [...rest, { taskId: task.id, sprintId: values.sprintId }];
          });
        }
        setOpen(activeView !== null && values.sprintId !== activeView ? null : { kind: "task", id: task.id, editing: false });
        setMoveFailed(false);
        setNotice({ kind: "success", text: TASK_MESSAGES.saved });
      }
    } catch (error) {
      if (!mountedRef.current) return;
      if (error instanceof TaskRejected) {
        setTaskErrors({ [problemField(error.problem)]: taskProblemMessage(error.problem) });
      } else {
        setFormMessage(TASK_MESSAGES.saveFailed);
      }
    } finally {
      lockRef.current = false;
      if (mountedRef.current) setBusy(false);
    }
  };

  const save = async (typed: string, selfId: string | undefined): Promise<void> => {
    if (columns === null || lockRef.current) return;
    const checked = checkColumnName(typed, columns, selfId);
    if (!checked.ok) {
      setFormMessage(columnProblemMessage(checked.problem));
      return;
    }
    lockRef.current = true;
    setBusy(true);
    setFormMessage(undefined);
    try {
      if (selfId === undefined) {
        const column = await store.add(checked.name);
        if (!mountedRef.current) return;
        setColumns((current) => [...(current ?? []), column]);
        setMoveFailed(false);
        setNotice({ kind: "success", text: TASK_COLUMN_MESSAGES.added });
      } else {
        const column = await store.rename(selfId, checked.name);
        if (!mountedRef.current) return;
        setColumns((current) => (current ?? []).map((item) => (item.id === selfId ? column : item)));
        setMoveFailed(false);
        setNotice({ kind: "success", text: TASK_COLUMN_MESSAGES.renamed });
      }
      setOpen(null);
    } catch (error) {
      if (!mountedRef.current) return;
      setFormMessage(
        error instanceof TaskColumnRejected ? columnProblemMessage(error.problem) : TASK_COLUMN_MESSAGES.saveFailed,
      );
    } finally {
      lockRef.current = false;
      if (mountedRef.current) setBusy(false);
    }
  };

  const confirmRemove = async (id: string): Promise<void> => {
    if (lockRef.current) return;
    lockRef.current = true;
    setBusy(true);
    try {
      await store.remove(id);
      if (!mountedRef.current) return;
      setColumns((current) => (current ?? []).filter((item) => item.id !== id));
      setOpen(null);
      setMoveFailed(false);
      setNotice({ kind: "success", text: TASK_COLUMN_MESSAGES.removed });
    } catch (error) {
      if (!mountedRef.current) return;
      setOpen(null);
      setMoveFailed(false);
      setNotice({
        kind: "alert",
        text: error instanceof TaskColumnHasTasks ? TASK_COLUMN_MESSAGES.hasTasks : TASK_COLUMN_MESSAGES.removeFailed,
      });
    } finally {
      lockRef.current = false;
      if (mountedRef.current) setBusy(false);
    }
  };

  const createTag = async (
    name: string,
    colour: TagColour,
  ): Promise<{ ok: true; tag: TaskTag } | { ok: false; message: string }> => {
    if (lockRef.current) return { ok: false, message: TAG_MESSAGES.saveFailed };
    lockRef.current = true;
    setBusy(true);
    try {
      const tag = await tagsStore.add(name, colour);
      if (mountedRef.current) {
        setTags((current) => [...current, tag]);
        setMoveFailed(false);
        setNotice({ kind: "success", text: TAG_MESSAGES.created });
      }
      return { ok: true, tag };
    } catch (error) {
      return {
        ok: false,
        message: error instanceof TaskTagRejected ? tagProblemMessage(error.problem) : TAG_MESSAGES.saveFailed,
      };
    } finally {
      lockRef.current = false;
      if (mountedRef.current) setBusy(false);
    }
  };

  const changeTag = async (
    id: string,
    name: string,
    colour: TagColour,
  ): Promise<{ ok: true } | { ok: false; message: string }> => {
    if (lockRef.current) return { ok: false, message: TAG_MESSAGES.saveFailed };
    lockRef.current = true;
    setBusy(true);
    try {
      const tag = await tagsStore.change(id, name, colour);
      if (mountedRef.current) {
        setTags((current) => current.map((item) => (item.id === tag.id ? tag : item)));
        setMoveFailed(false);
        setNotice({ kind: "success", text: TAG_MESSAGES.saved });
      }
      return { ok: true };
    } catch (error) {
      return {
        ok: false,
        message: error instanceof TaskTagRejected ? tagProblemMessage(error.problem) : TAG_MESSAGES.saveFailed,
      };
    } finally {
      lockRef.current = false;
      if (mountedRef.current) setBusy(false);
    }
  };

  const deleteTag = async (id: string): Promise<{ ok: true } | { ok: false; message: string }> => {
    if (lockRef.current) return { ok: false, message: TAG_MESSAGES.deleteFailed };
    lockRef.current = true;
    setBusy(true);
    try {
      await tagsStore.remove(id);
      if (mountedRef.current) {
        setTags((current) => current.filter((item) => item.id !== id));
        setLinks((current) => current.filter((link) => link.tagId !== id));
        setMoveFailed(false);
        setNotice({ kind: "success", text: TAG_MESSAGES.deleted });
      }
      return { ok: true };
    } catch {
      return { ok: false, message: TAG_MESSAGES.deleteFailed };
    } finally {
      lockRef.current = false;
      if (mountedRef.current) setBusy(false);
    }
  };

  const saveTaskTags = async (taskId: string, tagIds: string[]): Promise<void> => {
    if (lockRef.current) return;
    lockRef.current = true;
    setBusy(true);
    setFormMessage(undefined);
    try {
      const saved = await tagsStore.setForTask(taskId, tagIds);
      if (!mountedRef.current) return;
      pendingFocusRef.current = "edit-tags";
      setLinks((current) => [
        ...current.filter((link) => link.taskId !== taskId),
        ...saved.map((tagId) => ({ taskId, tagId })),
      ]);
      setOpen({ kind: "task", id: taskId, editing: false });
      setMoveFailed(false);
      setNotice({ kind: "success", text: TAG_MESSAGES.tasksSaved });
    } catch {
      if (mountedRef.current) setFormMessage(TAG_MESSAGES.saveFailed);
    } finally {
      lockRef.current = false;
      if (mountedRef.current) setBusy(false);
    }
  };

  const moveTask = async (requested: TaskMove, source: "drag" | "controls"): Promise<void> => {
    if (lockRef.current) return;
    const move = translateMove(tasks, shownTasks, requested);
    const result = applyMove(tasks, move);
    if (!result.ok || !result.changed) return;
    const previous = tasks;
    lockRef.current = true;
    setBusy(true);
    setNotice(null);
    setMoveFailed(false);
    setDoneFailed(false);
    if (source === "controls") pendingFocusRef.current = "move-to";
    setTasks(result.tasks);
    try {
      const saved = await moveStore.move(move);
      if (!mountedRef.current) return;
      setTasks(saved);
      setNotice({ kind: "success", text: TASK_MOVE_MESSAGES.moved });
      if (saved.some((task) => !previous.some((old) => old.id === task.id))) refreshAfterCopy();
    } catch {
      if (!mountedRef.current) return;
      setTasks(previous);
      setMoveFailed(true);
    } finally {
      lockRef.current = false;
      if (mountedRef.current) setBusy(false);
    }
  };

  const markDone = async (columnId: string | null, clicked: string): Promise<void> => {
    if (lockRef.current) return;
    lockRef.current = true;
    setBusy(true);
    setDoneFailed(false);
    setNotice(null);
    setMoveFailed(false);
    try {
      const saved = await doneStore.set(columnId);
      if (!mountedRef.current) return;
      setDoneColumnId(saved.doneColumnId);
      setTasks(saved.tasks);
      setNotice({ kind: "success", text: TASK_COLUMN_MESSAGES.doneSaved });
    } catch {
      if (mountedRef.current) setDoneFailed(true);
    } finally {
      pendingFocusRef.current = "done:" + clicked;
      if (mountedRef.current) setBusy(false);
      lockRef.current = false;
    }
  };

  type ItemOutcome = { ok: true } | { ok: false; message: string };

  const runItem = async (
    failure: string,
    action: () => Promise<void>,
  ): Promise<ItemOutcome> => {
    if (lockRef.current) return { ok: false, message: CHECKLIST_MESSAGES.saveFailed };
    lockRef.current = true;
    setBusy(true);
    setNotice(null);
    setMoveFailed(false);
    try {
      await action();
      return { ok: true };
    } catch (error) {
      return {
        ok: false,
        message: error instanceof TaskChecklistRejected ? checklistProblemMessage(error.problem) : failure,
      };
    } finally {
      lockRef.current = false;
      if (mountedRef.current) setBusy(false);
    }
  };

  const addItem = (taskId: string, text: string): Promise<ItemOutcome> =>
    runItem(CHECKLIST_MESSAGES.saveFailed, async () => {
      const item = await checklistStore.add(taskId, text);
      if (mountedRef.current) setItems((current) => [...current, item]);
    });

  const setItemDone = (id: string, done: boolean): Promise<ItemOutcome> =>
    runItem(CHECKLIST_MESSAGES.saveFailed, async () => {
      const item = await checklistStore.setDone(id, done);
      if (mountedRef.current) setItems((current) => current.map((entry) => (entry.id === id ? item : entry)));
    });

  const changeItemText = (id: string, text: string): Promise<ItemOutcome> =>
    runItem(CHECKLIST_MESSAGES.saveFailed, async () => {
      const item = await checklistStore.changeText(id, text);
      if (mountedRef.current) setItems((current) => current.map((entry) => (entry.id === id ? item : entry)));
    });

  const removeItem = (id: string): Promise<ItemOutcome> =>
    runItem(CHECKLIST_MESSAGES.removeFailed, async () => {
      await checklistStore.remove(id);
      if (mountedRef.current) setItems((current) => current.filter((entry) => entry.id !== id));
    });

  const runNote = async (failure: string, action: () => Promise<void>): Promise<ItemOutcome> => {
    if (lockRef.current) return { ok: false, message: NOTE_MESSAGES.saveFailed };
    lockRef.current = true;
    setBusy(true);
    setNotice(null);
    setMoveFailed(false);
    try {
      await action();
      return { ok: true };
    } catch (error) {
      return {
        ok: false,
        message: error instanceof TaskNotesRejected ? noteProblemMessage(error.problem) : failure,
      };
    } finally {
      lockRef.current = false;
      if (mountedRef.current) setBusy(false);
    }
  };

  const addNote = (taskId: string, text: string): Promise<ItemOutcome> =>
    runNote(NOTE_MESSAGES.saveFailed, async () => {
      const note = await notesStore.add(taskId, text);
      if (mountedRef.current) setNotes((current) => [note, ...current]);
    });

  const changeNote = (id: string, text: string): Promise<ItemOutcome> =>
    runNote(NOTE_MESSAGES.saveFailed, async () => {
      const note = await notesStore.changeText(id, text);
      if (mountedRef.current) setNotes((current) => current.map((entry) => (entry.id === id ? note : entry)));
    });

  const removeNote = (id: string): Promise<ItemOutcome> =>
    runNote(NOTE_MESSAGES.deleteFailed, async () => {
      await notesStore.remove(id);
      if (mountedRef.current) setNotes((current) => current.filter((entry) => entry.id !== id));
    });

  const addLink = async (taskId: string, choice: LinkChoice): Promise<ItemOutcome> => {
    if (lockRef.current) return { ok: true };
    lockRef.current = true;
    setBusy(true);
    setNotice(null);
    setMoveFailed(false);
    try {
      const link = await linksStore.add(taskId, choice);
      if (mountedRef.current) setTaskLinks((current) => (current === "failed" ? current : [...current, link]));
      return { ok: true };
    } catch (error) {
      if (error instanceof TaskLinksRejected && error.problem === "duplicate") {
        return { ok: false, message: duplicateMessage(choice.title) };
      }
      if (error instanceof TaskLinksRejected && error.problem === "too-many") {
        return { ok: false, message: LINK_MESSAGES.tooMany };
      }
      return { ok: false, message: LINK_MESSAGES.saveFailed };
    } finally {
      lockRef.current = false;
      if (mountedRef.current) setBusy(false);
    }
  };

  const removeLink = async (id: string): Promise<ItemOutcome> => {
    if (lockRef.current) return { ok: true };
    lockRef.current = true;
    setBusy(true);
    setNotice(null);
    setMoveFailed(false);
    try {
      await linksStore.remove(id);
      if (mountedRef.current) setTaskLinks((current) => (current === "failed" ? current : current.filter((link) => link.id !== id)));
      return { ok: true };
    } catch {
      return { ok: false, message: LINK_MESSAGES.removeFailed };
    } finally {
      lockRef.current = false;
      if (mountedRef.current) setBusy(false);
    }
  };

  const runTime = async (failure: string, action: () => Promise<void>): Promise<ItemOutcome> => {
    if (lockRef.current) return { ok: false, message: failure };
    lockRef.current = true;
    setBusy(true);
    setNotice(null);
    setMoveFailed(false);
    try {
      await action();
      return { ok: true };
    } catch (error) {
      return {
        ok: false,
        message: error instanceof TaskTimeRejected ? timeProblemMessage(error.problem) : failure,
      };
    } finally {
      lockRef.current = false;
      if (mountedRef.current) setBusy(false);
    }
  };

  // After a failed start or stop the screen re-reads once, inside the lock; a failed re-read changes nothing.
  const rereadTime = (): Promise<void> =>
    timeStore
      .list()
      .then((data) => {
        if (!mountedRef.current) return;
        setTimeEntries(data.entries);
        setTimers(data.timers);
        setClock({ serverMs: Date.parse(data.now), clientMs: Date.now() });
      })
      .catch(() => {
        // a failed re-read changes nothing
      });

  const startTimer = (taskId: string): Promise<ItemOutcome> =>
    runTime(TIME_MESSAGES.saveFailed, async () => {
      try {
        await timeStore.start(taskId).then((started) => {
          if (!mountedRef.current) return;
          setTimers((current) => [...current.filter((timer) => timer.taskId !== taskId), started.timer]);
          setClock({ serverMs: Date.parse(started.now), clientMs: Date.now() });
        });
      } catch (error) {
        await rereadTime();
        throw error;
      }
    });

  const stopTimer = (taskId: string): Promise<ItemOutcome> =>
    runTime(TIME_MESSAGES.saveFailed, async () => {
      try {
        const entry = await timeStore.stop(taskId);
        if (!mountedRef.current) return;
        setTimers((current) => current.filter((timer) => timer.taskId !== taskId));
        setTimeEntries((current) => placeEntry(current, entry));
      } catch (error) {
        await rereadTime();
        throw error;
      }
    });

  const addTime = (taskId: string, minutes: number, date: string): Promise<ItemOutcome> =>
    runTime(TIME_MESSAGES.saveFailed, async () => {
      const entry = await timeStore.add(taskId, minutes, date);
      if (mountedRef.current) setTimeEntries((current) => placeEntry(current, entry));
    });

  const removeTime = (id: string): Promise<ItemOutcome> =>
    runTime(TIME_MESSAGES.deleteFailed, async () => {
      await timeStore.remove(id);
      if (mountedRef.current) setTimeEntries((current) => current.filter((entry) => entry.id !== id));
    });

  const createSprint = async (values: SprintValues): Promise<SprintOutcome> => {
    if (lockRef.current) return { ok: false, errors: {}, message: SPRINT_MESSAGES.saveFailed };
    const checked = checkSprintValues(values, sprints);
    if (!checked.ok) {
      const errors: SprintFormErrors = {};
      for (const problem of Object.values(checked.problems)) {
        errors[sprintField(problem)] = sprintProblemMessage(problem);
      }
      return { ok: false, errors, message: undefined };
    }
    lockRef.current = true;
    setBusy(true);
    try {
      const sprint = await sprintsStore.add(checked.values);
      if (!mountedRef.current) return { ok: true };
      setSprints((current) => sortSprints([...current, sprint]));
      setOpen(null);
      setNotice({ kind: "success", text: SPRINT_MESSAGES.added });
      pendingFocusRef.current = "add-sprint";
      return { ok: true };
    } catch (error) {
      if (error instanceof TaskSprintRejected) {
        return {
          ok: false,
          errors: { [sprintField(error.problem)]: sprintProblemMessage(error.problem) },
          message: undefined,
        };
      }
      return { ok: false, errors: {}, message: SPRINT_MESSAGES.saveFailed };
    } finally {
      lockRef.current = false;
      if (mountedRef.current) setBusy(false);
    }
  };

  const openBurndown = (sprintId: string): void => {
    burndownRun.current += 1;
    const run = burndownRun.current;
    setBurndown({ sprintId, run, state: { status: "loading" } });
    const settle = (state: BurndownState): void => {
      if (!mountedRef.current || burndownRun.current !== run) return;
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

  const deleteSprint = async (id: string): Promise<void> => {
    if (lockRef.current) return;
    lockRef.current = true;
    setBusy(true);
    setSprintDeleteFailed(false);
    try {
      await sprintsStore.remove(id);
      if (!mountedRef.current) return;
      setSprints((current) => current.filter((sprint) => sprint.id !== id));
      setSprintLinks((current) => current.filter((link) => link.sprintId !== id));
      setView((current) => (current === id ? null : current));
      if (burndown !== null && burndown.sprintId === id) {
        burndownRun.current += 1;
        setBurndown(null);
      }
      setOpen(null);
      setNotice({ kind: "success", text: SPRINT_MESSAGES.deleted });
      pendingFocusRef.current = "add-sprint";
    } catch {
      if (mountedRef.current) setSprintDeleteFailed(true);
    } finally {
      lockRef.current = false;
      if (mountedRef.current) setBusy(false);
    }
  };

  const sprintTaskCounts: Record<string, number> = {};
  for (const link of sprintLinks) sprintTaskCounts[link.sprintId] = (sprintTaskCounts[link.sprintId] ?? 0) + 1;

  const confirmDelete = async (task: Task): Promise<void> => {
    if (lockRef.current) return;
    lockRef.current = true;
    setBusy(true);
    setDeleteFailed(false);
    try {
      await tasksStore.remove(task.id);
      if (!mountedRef.current) return;
      pendingFocusRef.current = task.columnId;
      setTasks((current) => current.filter((item) => item.id !== task.id));
      setLinks((current) => current.filter((link) => link.taskId !== task.id));
      setTaskLinks((current) => (current === "failed" ? current : current.filter((link) => link.taskId !== task.id)));
      setSprintLinks((current) => current.filter((link) => link.taskId !== task.id));
      setItems((current) => current.filter((item) => item.taskId !== task.id));
      setNotes((current) => current.filter((note) => note.taskId !== task.id));
      setTimeEntries((current) => current.filter((entry) => entry.taskId !== task.id));
      setTimers((current) => current.filter((timer) => timer.taskId !== task.id));
      setOpen(null);
      setMoveFailed(false);
      setNotice({ kind: "success", text: TASK_MESSAGES.deleted });
    } catch {
      if (mountedRef.current) setDeleteFailed(true);
    } finally {
      lockRef.current = false;
      if (mountedRef.current) setBusy(false);
    }
  };

  if (columns === null && !loadFailed) {
    // The board section appears only once the first read has settled, so what is on it is always true.
    return (
      <p role="status" className={styles.note}>
        {TASK_COLUMN_MESSAGES.loading}
      </p>
    );
  }

  return (
    <section aria-label="Tasks board" className={styles.board}>
      <h2 className={styles.heading}>Tasks</h2>
      {loadFailed ? <Notice kind="alert" text={TASK_COLUMN_MESSAGES.loadFailed} /> : null}
      {columns !== null ? (
        <>
          {notice !== null ? <Notice kind={notice.kind} text={notice.text} /> : null}
          {moveFailed ? (
            <p role="alert" style={{ ...errorStyle, color: "var(--foreground)", fontWeight: 600 }}>
              {TASK_MOVE_MESSAGES.failed}
            </p>
          ) : null}
          {doneFailed ? (
            <p role="alert" style={{ ...errorStyle, color: "var(--foreground)", fontWeight: 600 }}>
              {TASK_COLUMN_MESSAGES.doneFailed}
            </p>
          ) : null}
          <div className={styles.toolbar}>
            <button type="button" style={buttonStyle} disabled={busy} onClick={() => start({ kind: "add" })}>
              Add column
            </button>
            <button
              type="button"
              style={buttonStyle}
              disabled={busy}
              aria-expanded={manageOpen}
              onClick={toggleManage}
            >
              Manage tags
            </button>
            <TaskFilters
              values={activeFilters}
              tags={tags}
              matching={shownTasks.length}
              total={viewTasks.length}
              onChange={changeFilters}
              onClear={() => changeFilters(NO_FILTERS)}
            />
            <SprintPanel
            sprints={sprints}
            taskCounts={sprintTaskCounts}
            open={
              open?.kind === "add-sprint"
                ? { kind: "add" }
                : open?.kind === "delete-sprint"
                  ? { kind: "delete", id: open.id }
                  : null
            }
            busy={busy}
            deleteMessage={sprintDeleteFailed ? SPRINT_MESSAGES.deleteFailed : undefined}
            addRef={addSprintRef}
            onOpenAdd={() => start({ kind: "add-sprint" })}
            onOpenDelete={(id) => start({ kind: "delete-sprint", id })}
            onClose={() => start(null)}
            onSubmit={createSprint}
            onConfirmDelete={(id) => void deleteSprint(id)}
            view={activeView}
            onView={(id) => {
              start(null);
              burndownRun.current += 1;
              setBurndown(null);
              setView(id);
            }}
            note={viewNote}
            onBurndown={() => {
              if (activeView !== null) openBurndown(activeView);
            }}
            burndownRef={burndownButtonRef}
          />
          </div>
          {manageOpen ? (
            <TagManager
              tags={tags}
              links={links}
              busy={busy}
              onCreate={createTag}
              onChange={changeTag}
              onDelete={deleteTag}
            />
          ) : null}
          {open?.kind === "add" ? (
            <NameForm
              initial=""
              busy={busy}
              message={formMessage}
              onSubmit={(typed) => void save(typed, undefined)}
              onCancel={() => start(null)}
            />
          ) : null}
          {columns.length === 0 ? (
            <p role="status" className={styles.note}>
              {TASK_COLUMN_MESSAGES.empty}
            </p>
          ) : (
            <BoardDnd columns={columns} tasks={shownTasks} disabled={busy} onMove={(move) => void moveTask(move, "drag")}>
            <ol aria-label="Columns" className={styles.columns}>
              {columns.map((column) => (
                <ColumnItem
                  key={column.id}
                  columnId={column.id}
                  className={styles.column}
                  taskIds={columnTasks(shownTasks, column.id).map((task) => task.id)}
                >
                  <h3 className={styles.columnName}>{column.name}</h3>
                  <div role="group" aria-label={`Points in ${column.name}`}>
                    <p className={styles.columnPoints}>{pointsText(columnPoints(shownTasks, column.id))}</p>
                  </div>
                  {column.id === doneColumnId ? <p className={styles.doneLabel}>{DONE_COLUMN_LABEL}</p> : null}
                  <div className={styles.actions}>
                    <button
                      type="button"
                      style={buttonStyle}
                      disabled={busy}
                      ref={(element) => {
                        addTaskRefs.current[column.id] = element;
                      }}
                      onClick={() => start({ kind: "add-task", columnId: column.id })}
                    >
                      Add task
                    </button>
                    <button
                      type="button"
                      style={buttonStyle}
                      disabled={busy}
                      onClick={() => start({ kind: "rename", id: column.id })}
                    >
                      Rename
                    </button>
                    <button
                      type="button"
                      style={buttonStyle}
                      disabled={busy}
                      onClick={() => start({ kind: "remove", id: column.id })}
                    >
                      Remove
                    </button>
                    <button
                      type="button"
                      style={buttonStyle}
                      disabled={busy}
                      ref={(element) => {
                        doneRefs.current[column.id] = element;
                      }}
                      onClick={() => void markDone(column.id === doneColumnId ? null : column.id, column.id)}
                    >
                      {column.id === doneColumnId ? CLEAR_DONE_LABEL : MARK_DONE_LABEL}
                    </button>
                  </div>
                  {open?.kind === "rename" && open.id === column.id ? (
                    <NameForm
                      initial={column.name}
                      busy={busy}
                      message={formMessage}
                      onSubmit={(typed) => void save(typed, column.id)}
                      onCancel={() => start(null)}
                    />
                  ) : null}
                  {open?.kind === "remove" && open.id === column.id ? (
                    <div role="group" aria-label="Confirm remove" className={styles.confirm}>
                      <p className={styles.question}>{columnRemoveQuestion(column.name)}</p>
                      <div className={styles.actions}>
                        <button
                          type="button"
                          style={buttonStyle}
                          disabled={busy}
                          onClick={() => void confirmRemove(column.id)}
                        >
                          Confirm remove
                        </button>
                        <button type="button" style={buttonStyle} disabled={busy} onClick={() => start(null)}>
                          {LIST_MESSAGES.cancel}
                        </button>
                      </div>
                    </div>
                  ) : null}
                  {open?.kind === "add-task" && open.columnId === column.id ? (
                    <TaskForm
                      label="New task"
                      initial={{ ...NEW_TASK, sprintId: activeView ?? "" }}
                      sprints={sprints}
                      busy={busy}
                      errors={taskErrors}
                      message={formMessage}
                      onSubmit={(values) => void saveTask(values, { kind: "add", columnId: column.id })}
                      onCancel={() => start(null)}
                    />
                  ) : null}
                  {columnTasks(shownTasks, column.id).length === 0 ? (
                    <p className={styles.note}>{TASK_MOVE_MESSAGES.empty}</p>
                  ) : null}
                  {shownTasks.some((task) => task.columnId === column.id) ? (
                    <ul aria-label={`Tasks in ${column.name}`} className={styles.cards}>
                      {shownTasks
                        .filter((task) => task.columnId === column.id)
                        .map((task) => {
                          const isOpen = (open?.kind === "task" || open?.kind === "delete" || open?.kind === "task-tags") && open.id === task.id;
                          return (
                            <SortableCard
                              key={task.id}
                              task={task}
                              due={dueState(task, doneColumnId, dueToday)}
                              tags={tagsOfTask(tags, links, task.id)}
                              checklist={checklistCount(itemsOfTask(items, task.id))}
                              timeSpent={totalMinutes(entriesOfTask(timeEntries, task.id))}
                              sprint={sprintOfTask(sprints, sprintLinks, task.id)?.name ?? null}
                              linkCount={taskLinks === "failed" ? 0 : linkCountOf(taskLinks, task.id)}
                              isOpen={isOpen}
                              disabled={busy}
                              onToggle={() => start(isOpen ? null : { kind: "task", id: task.id, editing: false })}
                            />
                          );
                        })}
                    </ul>
                  ) : null}
                  {open?.kind === "task" || open?.kind === "delete" || open?.kind === "task-tags"
                    ? shownTasks
                        .filter((task) => task.id === open.id && task.columnId === column.id)
                        .map((task) =>
                          open.kind === "task-tags" ? (
                            <TaskTagsEditor
                              key={task.id}
                              tags={tags}
                              initialTagIds={tagsOfTask(tags, links, task.id).map((tag) => tag.id)}
                              busy={busy}
                              message={formMessage}
                              onCreateTag={createTag}
                              onSave={(tagIds) => void saveTaskTags(task.id, tagIds)}
                              onCancel={() => {
                                pendingFocusRef.current = "edit-tags";
                                start({ kind: "task", id: task.id, editing: false });
                              }}
                            />
                          ) : open.kind === "task" && open.editing ? (
                            <TaskForm
                              key={task.id}
                              label="Change task"
                              initial={fromTask(task, repeatOf(task.id), sprintIdOf(task.id))}
                              sprints={sprints}
                              busy={busy}
                              errors={taskErrors}
                              message={formMessage}
                              onSubmit={(values) => void saveTask(values, { kind: "change", id: task.id })}
                              onCancel={() => start({ kind: "task", id: task.id, editing: false })}
                            />
                          ) : (
                            <TaskDetails
                              key={task.id}
                              task={task}
                              repeats={repeatOf(task.id)}
                              busy={busy}
                              onEdit={() => start({ kind: "task", id: task.id, editing: true })}
                              onClose={() => start(null)}
                              onDelete={() => {
                                pendingFocusRef.current = "cancel";
                                start({ kind: "delete", id: task.id });
                              }}
                              deleteRef={deleteRef}
                              tags={tagsOfTask(tags, links, task.id)}
                              onEditTags={() => start({ kind: "task-tags", id: task.id })}
                              editTagsRef={editTagsRef}
                              place={placeOf(shownTasks, task.id) ?? { index: 0, count: 1 }}
                              columns={columns.map((item) => ({ id: item.id, name: item.name }))}
                              onMoveUp={() => {
                                const place = placeOf(shownTasks, task.id);
                                if (place !== null) {
                                  void moveTask({ id: task.id, columnId: task.columnId, index: place.index - 1 }, "controls");
                                }
                              }}
                              onMoveDown={() => {
                                const place = placeOf(shownTasks, task.id);
                                if (place !== null) {
                                  void moveTask({ id: task.id, columnId: task.columnId, index: place.index + 1 }, "controls");
                                }
                              }}
                              onMoveTo={(columnId) => void moveTask({ id: task.id, columnId, index: null }, "controls")}
                              moveToRef={moveToRef}
                              linkGroup={{
                                links: taskLinks === "failed" ? null : linksOfTask(taskLinks, task.id),
                                onLoadChoices: () => linksStore.choices(),
                                onAdd: (choice) => addLink(task.id, choice),
                                onRemove: (id) => removeLink(id),
                                onOpen: (link) => (link.kind === "note" ? props.onOpenNote(link.targetId) : props.onOpenPost(link.targetId)),
                              }}
                              items={itemsOfTask(items, task.id)}
                              onAddItem={(text) => addItem(task.id, text)}
                              onSetItemDone={setItemDone}
                              onChangeItemText={changeItemText}
                              onRemoveItem={removeItem}
                              notes={notesOfTask(notes, task.id)}
                              onAddNote={(text) => addNote(task.id, text)}
                              onChangeNote={changeNote}
                              onRemoveNote={removeNote}
                              timeEntries={entriesOfTask(timeEntries, task.id)}
                              timer={timerOfTask(timers, task.id)}
                              clock={clock}
                              onStartTimer={() => startTimer(task.id)}
                              onStopTimer={() => stopTimer(task.id)}
                              onAddTime={(minutes, date) => addTime(task.id, minutes, date)}
                              onRemoveTime={removeTime}
                            />
                          ),
                        )
                    : null}
                  {open?.kind === "delete"
                    ? tasks
                        .filter((task) => task.id === open.id && task.columnId === column.id)
                        .map((task) => (
                          <div
                            key={task.id}
                            ref={confirmRef}
                            role="group"
                            aria-label="Confirm delete"
                            className={styles.confirm}
                          >
                            <p className={styles.question}>{taskDeleteQuestion(task.title)}</p>
                            {deleteFailed ? (
                              <p role="alert" style={{ ...errorStyle, color: "var(--foreground)", fontWeight: 600 }}>
                                {TASK_MESSAGES.deleteFailed}
                              </p>
                            ) : null}
                            <div className={styles.actions}>
                              <button
                                type="button"
                                style={buttonStyle}
                                disabled={busy}
                                ref={cancelRef}
                                onClick={() => {
                                  pendingFocusRef.current = "delete";
                                  setDeleteFailed(false);
                                  setOpen({ kind: "task", id: task.id, editing: false });
                                }}
                              >
                                {LIST_MESSAGES.cancel}
                              </button>
                              <button
                                type="button"
                                style={buttonStyle}
                                disabled={busy}
                                onClick={() => void confirmDelete(task)}
                              >
                                Confirm delete
                              </button>
                            </div>
                          </div>
                        ))
                    : null}
                </ColumnItem>
              ))}
            </ol>
            </BoardDnd>
          )}
          {burndown !== null && activeSprint !== null && burndown.sprintId === activeSprint.id ? (
            <BurndownPanel key={burndown.run} sprint={activeSprint} state={burndown.state} onClose={closeBurndown} />
          ) : null}
        </>
      ) : null}
    </section>
  );
}
