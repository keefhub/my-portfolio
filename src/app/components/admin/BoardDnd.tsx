"use client";

import { createContext, useCallback, useContext, useEffect, useId, useRef, useState } from "react";
import {
  DndContext,
  DragOverlay,
  KeyboardSensor,
  MouseSensor,
  TouchSensor,
  useDroppable,
  useSensor,
  useSensors,
  type Announcements,
  type Collision,
  type CollisionDetection,
  type DragStartEvent,
  type KeyboardCoordinateGetter,
} from "@dnd-kit/core";
import { SortableContext, useSortable, verticalListSortingStrategy } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { MOVE_INSTRUCTIONS, moveAnnouncement, placeOf, type TaskMove } from "@/lib/admin/taskMove";
import { finishedCardText, pointsText, PRIORITY_LABELS, type Task } from "@/lib/admin/tasks";
import { formatDay } from "@/lib/admin/calendar";
import { dueLabel, type DueState } from "@/lib/admin/taskDue";
import type { TaskColumn } from "@/lib/admin/taskColumns";
import type { TaskTag } from "@/lib/admin/taskTags";
import { checklistCountText } from "@/lib/admin/taskChecklist";
import { cardTimeText } from "@/lib/admin/taskTime";
import { sprintCardText } from "@/lib/admin/taskSprints";
import { linkCountText } from "@/lib/admin/taskLinks";
import { TagChips } from "./TagParts";
import styles from "./taskBoard.module.css";

type Target = { columnId: string; index: number };

const COLUMN_PREFIX = "column:";
const AimedColumn = createContext<string | null>(null);
// True for a moment after a drag ends, so the click a pointer release can send never opens the card.
const DragEnded = createContext<{ current: boolean } | null>(null);

function inside(rect: { left: number; right: number; top: number; bottom: number }, x: number, y: number): boolean {
  return x >= rect.left && x <= rect.right && y >= rect.top && y <= rect.bottom;
}

export default function BoardDnd(props: {
  columns: TaskColumn[];
  tasks: Task[];
  disabled: boolean;
  onMove: (move: TaskMove) => void;
  children: React.ReactNode;
}): React.JSX.Element {
  const { tasks, onMove } = props;
  const contextId = useId();
  const targetRef = useRef<Target | null>(null);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [aimed, setAimed] = useState<string | null>(null);
  const keyboardRef = useRef(false);
  const tasksRef = useRef(tasks);
  const columnsRef = useRef(props.columns);
  useEffect(() => {
    tasksRef.current = tasks;
    columnsRef.current = props.columns;
  });
  const announcedRef = useRef<string | null>(null);
  const pickupRef = useRef<Target | null>(null);
  const endRef = useRef<Target | null>(null);
  const focusRef = useRef<string | null>(null);
  const dragEndedRef = useRef(false);

  useEffect(() => {
    const id = focusRef.current;
    if (id === null) return;
    const button = document.querySelector<HTMLElement>(`[data-task-id="${id}"] button`);
    if (button === null) return;
    focusRef.current = null;
    button.focus();
  });

  const coordinateGetter: KeyboardCoordinateGetter = (event, { active, currentCoordinates }) => {
    const code = event.code;
    if (!["ArrowDown", "ArrowUp", "ArrowRight", "ArrowLeft"].includes(code)) return undefined;
    event.preventDefault();
    const current = targetRef.current;
    if (current === null || active === null) return currentCoordinates;
    const held = String(active);
    const othersIn = (columnId: string): number =>
      tasksRef.current.filter((task) => task.columnId === columnId && task.id !== held).length;
    let next: Target = current;
    if (code === "ArrowDown") next = { columnId: current.columnId, index: Math.min(current.index + 1, othersIn(current.columnId)) };
    else if (code === "ArrowUp") next = { columnId: current.columnId, index: Math.max(current.index - 1, 0) };
    else {
      const at = columnsRef.current.findIndex((column) => column.id === current.columnId);
      const to = columnsRef.current[code === "ArrowRight" ? at + 1 : at - 1];
      if (at >= 0 && to !== undefined) next = { columnId: to.id, index: Math.min(current.index, othersIn(to.id)) };
    }
    if (next.columnId === current.columnId && next.index === current.index) return currentCoordinates;
    targetRef.current = next;
    return { x: currentCoordinates.x + 1, y: currentCoordinates.y };
  };

  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 6 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 250, tolerance: 8 } }),
    useSensor(KeyboardSensor, {
      keyboardCodes: { start: ["Space"], end: ["Space"], cancel: ["Escape", "Tab"] },
      coordinateGetter,
    }),
  );

  const collisionDetection = useCallback<CollisionDetection>(
    ({ active, droppableRects, droppableContainers, pointerCoordinates }) => {
      const held = String(active.id);
      const heldTask = tasks.find((task) => task.id === held);
      if (keyboardRef.current || pointerCoordinates === null) {
        const target = targetRef.current;
        if (target === null || heldTask === undefined) return [];
        const others = tasks.filter((task) => task.columnId === target.columnId && task.id !== held);
        const card = others[target.index] ?? others[others.length - 1];
        return [{ id: card === undefined ? `${COLUMN_PREFIX}${target.columnId}` : card.id }];
      }
      targetRef.current = null;
      if (heldTask === undefined) return [];
      const { x, y } = pointerCoordinates;
      let columnHit: Collision | null = null;
      for (const container of droppableContainers) {
        const rect = droppableRects.get(container.id);
        if (rect === undefined || !inside(rect, x, y)) continue;
        const id = String(container.id);
        if (id.startsWith(COLUMN_PREFIX)) {
          columnHit = { id: container.id };
          const columnId = id.slice(COLUMN_PREFIX.length);
          const others = tasks.filter((task) => task.columnId === columnId && task.id !== held);
          if (targetRef.current === null) targetRef.current = { columnId, index: others.length };
          continue;
        }
        const task = tasks.find((entry) => entry.id === id);
        if (task === undefined) continue;
        if (id === held) {
          const own = placeOf(tasks, held);
          targetRef.current = own === null ? null : { columnId: own.columnId, index: own.index };
        } else {
          const others = tasks.filter((entry) => entry.columnId === task.columnId && entry.id !== held);
          const at = others.findIndex((entry) => entry.id === id);
          const upper = y < rect.top + rect.height / 2;
          targetRef.current = { columnId: task.columnId, index: upper ? at : at + 1 };
        }
        return [{ id: container.id }];
      }
      return columnHit === null ? [] : [columnHit];
    },
    [tasks],
  );

  const clear = (): void => {
    targetRef.current = null;
    keyboardRef.current = false;
    setActiveId(null);
    setAimed(null);
  };

  const ended = (): void => {
    if (keyboardRef.current) return;
    dragEndedRef.current = true;
    window.setTimeout(() => {
      dragEndedRef.current = false;
    }, 100);
  };

  const columnName = (columnId: string): string => props.columns.find((column) => column.id === columnId)?.name ?? "";
  const titleOf = (id: string): string => tasks.find((task) => task.id === id)?.title ?? "";
  const keyOf = (target: Target): string => `${target.columnId}:${target.index}`;
  const textFor = (kind: "pickup" | "over" | "drop" | "cancel", id: string, target: Target): string => {
    const count = tasks.filter((task) => task.columnId === target.columnId && task.id !== id).length + 1;
    return moveAnnouncement(kind, titleOf(id), columnName(target.columnId), target.index + 1, count);
  };
  const pickupOf = (id: string): Target | null => {
    const own = placeOf(tasks, id);
    return own === null ? null : { columnId: own.columnId, index: own.index };
  };

  const announcements: Announcements = {
    onDragStart({ active }) {
      const id = String(active.id);
      const own = pickupOf(id);
      if (own === null) return undefined;
      pickupRef.current = own;
      announcedRef.current = keyOf(own);
      return textFor("pickup", id, own);
    },
    onDragOver({ active }) {
      const target = targetRef.current;
      if (target === null || keyOf(target) === announcedRef.current) return undefined;
      announcedRef.current = keyOf(target);
      return textFor("over", String(active.id), target);
    },
    onDragMove({ active }) {
      const target = targetRef.current;
      if (target === null || keyOf(target) === announcedRef.current) return undefined;
      announcedRef.current = keyOf(target);
      return textFor("over", String(active.id), target);
    },
    onDragEnd({ active }) {
      const id = String(active.id);
      const target = endRef.current;
      endRef.current = null;
      if (target !== null) return textFor("drop", id, target);
      const back = pickupRef.current;
      return back === null ? undefined : textFor("cancel", id, back);
    },
    onDragCancel({ active }) {
      const back = pickupRef.current;
      return back === null ? undefined : textFor("cancel", String(active.id), back);
    },
  };

  const activeTask = activeId === null ? undefined : tasks.find((task) => task.id === activeId);

  return (
    <DndContext
      id={contextId}
      sensors={sensors}
      collisionDetection={collisionDetection}
      accessibility={{
        container: typeof document === "undefined" ? undefined : document.body,
        screenReaderInstructions: { draggable: MOVE_INSTRUCTIONS },
        announcements,
      }}
      onDragStart={(event: DragStartEvent) => {
        const id = String(event.active.id);
        keyboardRef.current = event.activatorEvent.type === "keydown";
        const own = pickupOf(id);
        pickupRef.current = own;
        announcedRef.current = own === null ? null : keyOf(own);
        if (keyboardRef.current) targetRef.current = own;
        setActiveId(id);
        setAimed(targetRef.current?.columnId ?? null);
      }}
      onDragOver={() => setAimed(targetRef.current?.columnId ?? null)}
      onDragMove={() => setAimed(targetRef.current?.columnId ?? null)}
      onDragEnd={(event) => {
        const target = targetRef.current;
        const id = String(event.active.id);
        endRef.current = target;
        if (keyboardRef.current) focusRef.current = id;
        ended();
        clear();
        if (target === null) return;
        const own = placeOf(tasks, id);
        if (own === null || (own.columnId === target.columnId && own.index === target.index)) return;
        onMove({ id, columnId: target.columnId, index: target.index });
      }}
      onDragCancel={(event) => {
        if (keyboardRef.current) focusRef.current = String(event.active.id);
        ended();
        clear();
      }}
    >
      <DragEnded.Provider value={dragEndedRef}>
        <AimedColumn.Provider value={aimed}>{props.children}</AimedColumn.Provider>
      </DragEnded.Provider>
      <DragOverlay dropAnimation={null}>
        {activeTask === undefined ? null : (
          <div aria-hidden="true" className={styles.dragCopy}>
            <p className={styles.dragCopyTitle}>{activeTask.title}</p>
            <p className={styles.cardMeta}>{PRIORITY_LABELS[activeTask.priority]}</p>
          </div>
        )}
      </DragOverlay>
    </DndContext>
  );
}

export function SortableCard(props: {
  task: Task;
  due: DueState;
  tags: TaskTag[];
  checklist: { done: number; total: number };
  timeSpent: number;
  sprint?: string | null;
  linkCount: number;
  isOpen: boolean;
  disabled: boolean;
  onToggle: () => void;
}): React.JSX.Element {
  const { task } = props;
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: task.id });
  const dragEnded = useContext(DragEnded);
  const ignoreClickRef = useRef(false);
  return (
    <li
      ref={setNodeRef}
      className={isDragging ? `${styles.card} ${styles.cardDragging}` : styles.card}
      data-task-id={task.id}
      style={{ transform: CSS.Transform.toString(transform), transition }}
    >
      <button
        type="button"
        className={styles.cardButton}
        aria-expanded={props.isOpen}
        aria-roledescription={attributes["aria-roledescription"]}
        aria-describedby={attributes["aria-describedby"]}
        tabIndex={attributes.tabIndex}
        {...(props.disabled ? {} : listeners)}
        onKeyDown={(event) => {
          ignoreClickRef.current = false;
          if (!props.disabled) listeners?.onKeyDown(event);
        }}
        onKeyUp={(event) => {
          if (event.code !== "Space") return;
          ignoreClickRef.current = true;
          window.setTimeout(() => {
            ignoreClickRef.current = false;
          }, 0);
        }}
        onBlur={() => {
          ignoreClickRef.current = false;
        }}
        onClick={() => {
          if (ignoreClickRef.current || dragEnded?.current === true) {
            ignoreClickRef.current = false;
            return;
          }
          props.onToggle();
        }}
      >
        {task.title}
      </button>
      <p className={styles.cardMeta}>{PRIORITY_LABELS[task.priority]}</p>
      {task.dueDate !== null ? <p className={styles.cardMeta}>Due {formatDay(task.dueDate)}</p> : null}
      {props.due !== null ? (
        <p
          className={styles.cardMeta}
          style={props.due === "overdue" ? { color: "var(--foreground)", fontWeight: 700 } : { color: "var(--foreground)" }}
        >
          {dueLabel(props.due)}
        </p>
      ) : null}
      {task.points !== null ? <p className={styles.cardMeta}>{pointsText(task.points)}</p> : null}
      {task.finishedOn !== null ? <p className={styles.cardMeta}>{finishedCardText(task.finishedOn)}</p> : null}
      {typeof props.sprint === "string" ? <p className={styles.cardMeta}>{sprintCardText(props.sprint)}</p> : null}
      {props.linkCount > 0 ? <p className={styles.cardMeta}>{linkCountText(props.linkCount)}</p> : null}
      {props.checklist.total > 0 ? <p className={styles.cardMeta}>{checklistCountText(props.checklist)}</p> : null}
      {props.timeSpent > 0 ? <p className={styles.cardMeta}>{cardTimeText(props.timeSpent)}</p> : null}
      <TagChips tags={props.tags} />
    </li>
  );
}

export function ColumnItem(props: {
  columnId: string;
  className: string;
  taskIds: string[];
  children: React.ReactNode;
}): React.JSX.Element {
  const { setNodeRef } = useDroppable({ id: `${COLUMN_PREFIX}${props.columnId}` });
  const aimed = useContext(AimedColumn) === props.columnId;
  return (
    <li ref={setNodeRef} className={aimed ? `${props.className} ${styles.columnAimed}` : props.className}>
      <SortableContext items={props.taskIds} strategy={verticalListSortingStrategy}>
        {props.children}
      </SortableContext>
    </li>
  );
}
