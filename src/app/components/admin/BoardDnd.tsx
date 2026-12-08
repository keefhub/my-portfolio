"use client";

import { createContext, useCallback, useContext, useId, useRef, useState } from "react";
import {
  DndContext,
  DragOverlay,
  MouseSensor,
  TouchSensor,
  useDroppable,
  useSensor,
  useSensors,
  type Collision,
  type CollisionDetection,
  type DragStartEvent,
} from "@dnd-kit/core";
import { SortableContext, useSortable, verticalListSortingStrategy } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { MOVE_INSTRUCTIONS, placeOf, type TaskMove } from "@/lib/admin/taskMove";
import { PRIORITY_LABELS, type Task } from "@/lib/admin/tasks";
import { formatDay } from "@/lib/admin/calendar";
import type { TaskColumn } from "@/lib/admin/taskColumns";
import type { TaskTag } from "@/lib/admin/taskTags";
import { TagChips } from "./TagParts";
import styles from "./taskBoard.module.css";

type Target = { columnId: string; index: number };

const COLUMN_PREFIX = "column:";
const AimedColumn = createContext<string | null>(null);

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
  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 6 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 250, tolerance: 8 } }),
  );

  const collisionDetection = useCallback<CollisionDetection>(
    ({ active, droppableRects, droppableContainers, pointerCoordinates }) => {
      targetRef.current = null;
      if (pointerCoordinates === null) return [];
      const { x, y } = pointerCoordinates;
      const held = String(active.id);
      const heldTask = tasks.find((task) => task.id === held);
      if (heldTask === undefined) return [];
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
    setActiveId(null);
    setAimed(null);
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
      }}
      onDragStart={(event: DragStartEvent) => {
        setActiveId(String(event.active.id));
        setAimed(targetRef.current?.columnId ?? null);
      }}
      onDragOver={() => setAimed(targetRef.current?.columnId ?? null)}
      onDragEnd={(event) => {
        const target = targetRef.current;
        const id = String(event.active.id);
        clear();
        if (target === null) return;
        const own = placeOf(tasks, id);
        if (own === null || (own.columnId === target.columnId && own.index === target.index)) return;
        onMove({ id, columnId: target.columnId, index: target.index });
      }}
      onDragCancel={clear}
    >
      <AimedColumn.Provider value={aimed}>{props.children}</AimedColumn.Provider>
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
  tags: TaskTag[];
  isOpen: boolean;
  disabled: boolean;
  onToggle: () => void;
}): React.JSX.Element {
  const { task } = props;
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: task.id });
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
        onClick={props.onToggle}
      >
        {task.title}
      </button>
      <p className={styles.cardMeta}>{PRIORITY_LABELS[task.priority]}</p>
      {task.dueDate !== null ? <p className={styles.cardMeta}>Due {formatDay(task.dueDate)}</p> : null}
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
