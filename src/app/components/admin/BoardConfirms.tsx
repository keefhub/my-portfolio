"use client";

import { LIST_MESSAGES } from "@/lib/admin/list";
import { columnRemoveQuestion, type TaskColumn } from "@/lib/admin/taskColumns";
import { TASK_MESSAGES, taskDeleteQuestion, type Task } from "@/lib/admin/tasks";
import { buttonProps, ErrorMessage } from "./formParts";
import styles from "./taskBoard.module.css";

export function RemoveColumnConfirm(props: {
  column: TaskColumn;
  busy: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}): React.JSX.Element {
  return (
    <div role="group" aria-label="Confirm delete" className={styles.confirm}>
      <p className={styles.question}>{columnRemoveQuestion(props.column.name)}</p>
      <div className={styles.actions}>
        <button type="button" {...buttonProps("secondary")} disabled={props.busy} onClick={props.onConfirm}>
          Confirm delete
        </button>
        <button type="button" {...buttonProps("secondary")} disabled={props.busy} onClick={props.onCancel}>
          {LIST_MESSAGES.cancel}
        </button>
      </div>
    </div>
  );
}

export function DeleteTaskConfirm(props: {
  task: Task;
  busy: boolean;
  failed: boolean;
  groupRef: React.Ref<HTMLDivElement>;
  cancelRef: React.Ref<HTMLButtonElement>;
  onConfirm: () => void;
  onCancel: () => void;
}): React.JSX.Element {
  const { task, busy, failed, groupRef, cancelRef, onConfirm, onCancel } = props;
  return (
    <div ref={groupRef} role="group" aria-label="Confirm delete" className={styles.confirm}>
      <p className={styles.question}>{taskDeleteQuestion(task.title)}</p>
      {failed ? (
        <ErrorMessage text={TASK_MESSAGES.deleteFailed} />
      ) : null}
      <div className={styles.actions}>
        <button type="button" {...buttonProps("secondary")} disabled={busy} ref={cancelRef} onClick={onCancel}>
          {LIST_MESSAGES.cancel}
        </button>
        <button type="button" {...buttonProps("secondary")} disabled={busy} onClick={onConfirm}>
          Confirm delete
        </button>
      </div>
    </div>
  );
}
