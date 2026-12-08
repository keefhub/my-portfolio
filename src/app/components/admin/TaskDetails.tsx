"use client";

import { useEffect, useState } from "react";
import { formatDay } from "@/lib/admin/calendar";
import { PRIORITY_LABELS, type Task } from "@/lib/admin/tasks";
import { markdownToHtml } from "@/lib/markdown";
import PostBody from "@/app/components/blog/PostBody";
import { buttonStyle } from "./formParts";
import styles from "./taskBoard.module.css";

type Converted = { source: string; html: string; failed: boolean };

export default function TaskDetails(props: {
  task: Task;
  busy: boolean;
  onEdit: () => void;
  onClose: () => void;
  onDelete: () => void;
  deleteRef: React.Ref<HTMLButtonElement>;
}): React.JSX.Element {
  const { task, busy, deleteRef } = props;
  const description = task.description;
  const [converted, setConverted] = useState<Converted | null>(null);

  useEffect(() => {
    if (description === "") return;
    let mounted = true;
    async function convert(): Promise<void> {
      let next: Converted;
      try {
        next = { source: description, html: await markdownToHtml(description), failed: false };
      } catch {
        next = { source: description, html: "", failed: true };
      }
      if (mounted) setConverted(next);
    }
    void convert();
    return () => {
      mounted = false;
    };
  }, [description]);

  const current = converted !== null && converted.source === description ? converted : null;

  let body: React.ReactNode = null;
  if (description === "") {
    body = <p className={styles.detailText}>No description</p>;
  } else if (current !== null && current.failed) {
    body = <p className={styles.plainBody}>{description}</p>;
  } else if (current !== null) {
    body = <PostBody html={current.html} />;
  }

  return (
    <div role="group" aria-label="Task details" className={styles.details}>
      <h4 className={styles.detailTitle}>{task.title}</h4>
      <p className={styles.detailText}>Priority: {PRIORITY_LABELS[task.priority]}</p>
      <p className={styles.detailText}>{task.dueDate !== null ? `Due: ${formatDay(task.dueDate)}` : "No due date"}</p>
      <div role="region" aria-label="Description" className={styles.description}>
        {body}
      </div>
      <div className={styles.actions}>
        <button type="button" style={buttonStyle} disabled={busy} onClick={props.onEdit}>
          Edit task
        </button>
        <button type="button" style={buttonStyle} disabled={busy} onClick={props.onDelete} ref={deleteRef}>
          Delete
        </button>
        <button type="button" style={buttonStyle} onClick={props.onClose}>
          Close
        </button>
      </div>
    </div>
  );
}
