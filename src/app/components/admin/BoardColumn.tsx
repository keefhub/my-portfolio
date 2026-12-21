"use client";

import { useMemo, useState } from "react";

import { checklistCount, itemsOfTask } from "@/lib/admin/taskChecklist";
import { CLEAR_DONE_LABEL, DONE_COLUMN_LABEL, MARK_DONE_LABEL, type TaskColumn } from "@/lib/admin/taskColumns";
import { dueState } from "@/lib/admin/taskDue";
import { linkCountOf } from "@/lib/admin/taskLinks";
import { columnTasks, TASK_MOVE_MESSAGES } from "@/lib/admin/taskMove";
import { sprintOfTask } from "@/lib/admin/taskSprints";
import { tagsOfTask } from "@/lib/admin/taskTags";
import { entriesOfTask, totalMinutes } from "@/lib/admin/taskTime";
import { columnPoints, DEFAULT_PRIORITY, pointsText, type TaskFormValues } from "@/lib/admin/tasks";
import { ColumnItem, SortableCard } from "./BoardDnd";
import { DeleteTaskConfirm, RemoveColumnConfirm } from "./BoardConfirms";
import { openTaskId } from "./boardTypes";
import { buttonClass, buttonProps } from "./formParts";
import FormWindow from "./FormWindow";
import { useFormWindow } from "./useFormWindow";
import NameForm from "./NameForm";
import TaskForm from "./TaskForm";
import TaskModal from "./TaskModal";
import TaskPanel from "./TaskPanel";
import type { TaskBoardModel } from "./useTaskBoard";
import styles from "./taskBoard.module.css";

const NEW_TASK: TaskFormValues = { title: "", description: "", priority: DEFAULT_PRIORITY, dueDate: "", points: "", repeats: "none", sprintId: "" };

export default function BoardColumn(props: {
  board: TaskBoardModel;
  column: TaskColumn;
  lane: number;
  onOpenNote: (id: string) => void;
  onOpenPost: (slug: string) => void;
}): React.JSX.Element {
  const { board, column } = props;
  const { open, busy, start, detail, focus, sprint } = board;
  const renameWindow = useFormWindow(`rename-column-${column.id}`, { open: props.board.open?.kind === "rename" && props.board.open.id === column.id });
  const addWindow = useFormWindow(`add-task-${column.id}`, { open: props.board.open?.kind === "add-task" && props.board.open.columnId === column.id });
  const addInitial = useMemo(() => ({ ...NEW_TASK, sprintId: sprint.activeView ?? "" }), [sprint.activeView]);
  const inColumn = columnTasks(board.shownTasks, column.id);
  const isDone = column.id === board.doneColumnId;
  const openId = openTaskId(open);
  // The opened task is shown in a modal inside the column it sits in, so it stays within that column in the page.
  const modalTask = openId === null ? undefined : board.tasks.find((task) => task.id === openId && task.columnId === column.id);

  return (
    <ColumnItem
      columnId={column.id}
      lane={props.lane}
      className={styles.column}
      taskIds={inColumn.map((task) => task.id)}
    >
      <div className={styles.laneHead}>
        <h3 className={styles.columnName}>{column.name}</h3>
        <div role="group" aria-label={`Points in ${column.name}`}>
          <p className={styles.columnPoints}>{pointsText(columnPoints(board.shownTasks, column.id))}</p>
        </div>
      </div>
      {isDone ? <p className={styles.doneLabel}>{DONE_COLUMN_LABEL}</p> : null}
      <div className={styles.laneActions}>
        <button
          type="button"
          {...buttonProps("quiet")}
          className={buttonClass("quiet", styles.laneAction)}
          disabled={busy}
          onClick={() => start({ kind: "rename", id: column.id })}
        >
          Rename
        </button>
        <button
          type="button"
          {...buttonProps("quiet")}
          className={buttonClass("quiet", styles.laneAction)}
          disabled={busy}
          onClick={() => start({ kind: "remove", id: column.id })}
        >
          Delete
        </button>
        <button
          type="button"
          {...buttonProps("quiet")}
          className={buttonClass("quiet", styles.laneAction)}
          disabled={busy}
          ref={focus.doneRef(column.id)}
          onClick={() => void board.markDone(isDone ? null : column.id, column.id)}
        >
          {isDone ? CLEAR_DONE_LABEL : MARK_DONE_LABEL}
        </button>
      </div>
      {open?.kind === "rename" && open.id === column.id ? (
        <FormWindow
          title="Rename column"
          thing="column"
          formId={renameWindow.formId}
          dirty={renameWindow.dirty}
          busy={busy}
          onClose={() => start(null)}
        >
          <NameForm
            initial={column.name}
            formId={renameWindow.formId}
            onDirtyChange={renameWindow.onDirtyChange}
            busy={busy}
            message={board.formMessage}
            onSubmit={(typed) => void board.saveColumn(typed, column.id)}
            onCancel={() => start(null)}
          />
        </FormWindow>
      ) : null}
      {open?.kind === "remove" && open.id === column.id ? (
        <RemoveColumnConfirm
          column={column}
          busy={busy}
          onConfirm={() => void board.confirmRemove(column.id)}
          onCancel={() => start(null)}
        />
      ) : null}
      {open?.kind === "add-task" && open.columnId === column.id ? (
        <FormWindow
          title="Add task"
          thing="task"
          formId={addWindow.formId}
          dirty={addWindow.dirty}
          busy={busy}
          onClose={() => start(null)}
        >
          <TaskForm
            label="New task"
            formId={addWindow.formId}
            onDirtyChange={addWindow.onDirtyChange}
            initial={addInitial}
            sprints={sprint.sprints}
            busy={busy}
            errors={board.taskErrors}
            message={board.formMessage}
            onSubmit={(values) => void board.saveTask(values, { kind: "add", columnId: column.id })}
            onCancel={() => start(null)}
          />
        </FormWindow>
      ) : null}
      {inColumn.length === 0 ? <p className={styles.note}>{TASK_MOVE_MESSAGES.empty}</p> : null}
      {inColumn.length > 0 ? (
        <ul aria-label={`Tasks in ${column.name}`} className={styles.cards}>
          {inColumn.map((task) => {
            const isOpen = openId === task.id;
            return (
              <SortableCard
                key={task.id}
                task={task}
                due={dueState(task, board.doneColumnId, board.dueToday)}
                tags={tagsOfTask(board.tags, board.links, task.id)}
                checklist={checklistCount(itemsOfTask(detail.items, task.id))}
                timeSpent={totalMinutes(entriesOfTask(detail.timeEntries, task.id))}
                sprint={sprintOfTask(sprint.sprints, sprint.sprintLinks, task.id)?.name ?? null}
                linkCount={detail.taskLinks === null ? 0 : linkCountOf(detail.taskLinks, task.id)}
                isOpen={isOpen}
                disabled={busy}
                onToggle={() => start(isOpen ? null : { kind: "task", id: task.id, editing: false })}
              />
            );
          })}
        </ul>
      ) : null}
      <button
        type="button"
        {...buttonProps("addRow")}
        disabled={busy}
        ref={focus.addTaskRef(column.id)}
        onClick={() => start({ kind: "add-task", columnId: column.id })}
      >
        Add task
      </button>
      {modalTask !== undefined ? (
        <TaskModal
          key={modalTask.id}
          label={modalTask.title}
          size={open?.kind === "task" && open.editing ? "narrow" : open?.kind === "task-tags" ? "narrow" : "wide"}
          canDismiss={open?.kind === "task" && !open.editing && !busy}
          onDismiss={() => start(null)}
        >
          <TaskPanel board={board} task={modalTask} onOpenNote={props.onOpenNote} onOpenPost={props.onOpenPost} />
          {open?.kind === "delete" ? (
            <div className={styles.modalConfirm}>
              <DeleteTaskConfirm
                task={modalTask}
                busy={busy}
                failed={board.failed.delete}
                groupRef={board.confirmRef}
                cancelRef={focus.cancelRef}
                onConfirm={() => void board.confirmDelete(modalTask)}
                onCancel={() => board.cancelDelete(modalTask.id)}
              />
            </div>
          ) : null}
        </TaskModal>
      ) : null}
    </ColumnItem>
  );
}
