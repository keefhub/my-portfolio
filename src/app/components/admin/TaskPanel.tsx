"use client";

import { fromTask, type Task } from "@/lib/admin/tasks";
import { itemsOfTask } from "@/lib/admin/taskChecklist";
import { linksOfTask } from "@/lib/admin/taskLinks";
import { notesOfTask } from "@/lib/admin/taskNotes";
import { placeOf } from "@/lib/admin/taskMove";
import { linksStore } from "@/lib/admin/taskStores";
import { tagsOfTask } from "@/lib/admin/taskTags";
import { entriesOfTask, timerOfTask } from "@/lib/admin/taskTime";
import TaskDetails from "./TaskDetails";
import TaskForm from "./TaskForm";
import TaskTagsEditor from "./TaskTagsEditor";
import type { TaskBoardModel } from "./useTaskBoard";
import styles from "./taskBoard.module.css";
import windowStyles from "./formWindow.module.css";

// What an opened task shows inside its modal: the tag editor, the change form or the details.
export default function TaskPanel(props: {
  board: TaskBoardModel;
  task: Task;
  onOpenNote: (id: string) => void;
  onOpenPost: (slug: string) => void;
}): React.JSX.Element | null {
  const { board, task } = props;
  const { open, detail, focus, busy, start } = board;
  if (open === null) return null;
  const columns = board.columns ?? [];
  const taskTags = tagsOfTask(board.tags, board.links, task.id);
  const showDetails = (): void => start({ kind: "task", id: task.id, editing: false });

  if (open.kind === "task-tags") {
    return (
      <div className={styles.modalPlain}>
        <h4 className={windowStyles.modalTitle}>Edit tags</h4>
        <p className={styles.modalCrumb}>{task.title}</p>
        <TaskTagsEditor
          tags={board.tags}
          initialTagIds={taskTags.map((tag) => tag.id)}
          busy={busy}
          message={board.formMessage}
          onCreateTag={board.createTag}
          onSave={(tagIds) => void board.saveTaskTags(task.id, tagIds)}
          onCancel={() => {
            focus.request({ kind: "edit-tags" });
            showDetails();
          }}
        />
      </div>
    );
  }
  if (open.kind === "task" && open.editing) {
    return (
      <div className={styles.modalPlain}>
        <h4 className={windowStyles.modalTitle}>Change task</h4>
        <TaskForm
          label="Change task"
          initial={fromTask(task, board.repeatOf(task.id), board.sprint.sprintIdOf(task.id))}
          sprints={board.sprint.sprints}
          busy={busy}
          errors={board.taskErrors}
          message={board.formMessage}
          onSubmit={(values) => void board.saveTask(values, { kind: "change", id: task.id })}
          onCancel={showDetails}
        />
      </div>
    );
  }
  const place = placeOf(board.shownTasks, task.id);
  const moveBy = (step: number): void => {
    if (place !== null) {
      void board.moveTask({ id: task.id, columnId: task.columnId, index: place.index + step }, "controls");
    }
  };
  return (
    <TaskDetails
      task={task}
      repeats={board.repeatOf(task.id)}
      busy={busy}
      tags={taskTags}
      place={place ?? { index: 0, count: 1 }}
      columns={columns.map((item) => ({ id: item.id, name: item.name }))}
      actions={{
        onEdit: () => start({ kind: "task", id: task.id, editing: true }),
        onClose: () => start(null),
        onDelete: () => {
          focus.request({ kind: "cancel" });
          start({ kind: "delete", id: task.id });
        },
        onEditTags: () => start({ kind: "task-tags", id: task.id }),
        onMoveUp: () => moveBy(-1),
        onMoveDown: () => moveBy(1),
        onMoveTo: (columnId) => void board.moveTask({ id: task.id, columnId, index: null }, "controls"),
      }}
      refs={{ deleteRef: focus.deleteRef, editTagsRef: focus.editTagsRef, moveToRef: focus.moveToRef }}
      checklist={{
        items: itemsOfTask(detail.items, task.id),
        onAdd: (text) => detail.checklist.onAdd(task.id, text),
        onSetDone: detail.checklist.onSetDone,
        onChangeText: detail.checklist.onChangeText,
        onRemove: detail.checklist.onRemove,
      }}
      notes={{
        notes: notesOfTask(detail.notes, task.id),
        onAdd: (text) => detail.noteActions.onAdd(task.id, text),
        onChangeText: detail.noteActions.onChangeText,
        onRemove: detail.noteActions.onRemove,
      }}
      time={{
        entries: entriesOfTask(detail.timeEntries, task.id),
        timer: timerOfTask(detail.timers, task.id),
        clock: detail.clock,
        onStart: () => detail.time.onStart(task.id),
        onStop: () => detail.time.onStop(task.id),
        onAdd: (minutes, date) => detail.time.onAdd(task.id, minutes, date),
        onRemove: detail.time.onRemove,
      }}
      links={{
        links: detail.taskLinks === null ? null : linksOfTask(detail.taskLinks, task.id),
        onLoadChoices: () => linksStore.choices(),
        onAdd: (choice) => detail.linkActions.onAdd(task.id, choice),
        onRemove: detail.linkActions.onRemove,
        onOpen: (link) => (link.kind === "note" ? props.onOpenNote(link.targetId) : props.onOpenPost(link.targetId)),
      }}
    />
  );
}
