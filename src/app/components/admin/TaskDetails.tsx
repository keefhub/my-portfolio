"use client";

import { useEffect, useState } from "react";
import { formatDay } from "@/lib/admin/calendar";
import { finishedDetailsText, PRIORITY_LABELS, type Task } from "@/lib/admin/tasks";
import { isActiveRepeat, repeatsText, type TaskRepeat } from "@/lib/admin/taskRepeat";
import { TAG_MESSAGES, type TaskTag } from "@/lib/admin/taskTags";
import { markdownToHtml } from "@/lib/markdown";
import PostBody from "@/app/components/blog/PostBody";
import { buttonStyle } from "./formParts";
import type { ChecklistItem } from "@/lib/admin/taskChecklist";
import type { TaskNote } from "@/lib/admin/taskNotes";
import type { LinkChoice, TaskLink } from "@/lib/admin/taskLinks";
import { TagChips } from "./TagParts";
import TaskChecklist from "./TaskChecklist";
import type { TaskTimer, TimeClock, TimeEntry } from "@/lib/admin/taskTime";
import type { Outcome } from "./useLockedAction";
import TaskLinks from "./TaskLinks";
import TaskNotes from "./TaskNotes";
import TaskTime from "./TaskTime";
import styles from "./taskBoard.module.css";

type Converted = { source: string; html: string; failed: boolean };

export type DetailActions = {
  onEdit: () => void;
  onClose: () => void;
  onDelete: () => void;
  onEditTags: () => void;
  onMoveUp: () => void;
  onMoveDown: () => void;
  onMoveTo: (columnId: string) => void;
};

export type DetailRefs = {
  deleteRef: React.Ref<HTMLButtonElement>;
  editTagsRef: React.Ref<HTMLButtonElement>;
  moveToRef: React.Ref<HTMLButtonElement>;
};

export type ChecklistGroup = {
  items: ChecklistItem[];
  onAdd: (text: string) => Promise<Outcome>;
  onSetDone: (id: string, done: boolean) => Promise<Outcome>;
  onChangeText: (id: string, text: string) => Promise<Outcome>;
  onRemove: (id: string) => Promise<Outcome>;
};

export type NotesGroup = {
  notes: TaskNote[];
  onAdd: (text: string) => Promise<Outcome>;
  onChangeText: (id: string, text: string) => Promise<Outcome>;
  onRemove: (id: string) => Promise<Outcome>;
};

export type TimeGroup = {
  entries: TimeEntry[];
  timer: TaskTimer | null;
  clock: TimeClock;
  onStart: () => Promise<Outcome>;
  onStop: () => Promise<Outcome>;
  onAdd: (minutes: number, date: string) => Promise<Outcome>;
  onRemove: (id: string) => Promise<Outcome>;
};

export type LinkGroup = {
  links: TaskLink[] | null;
  onLoadChoices: () => Promise<LinkChoice[]>;
  onAdd: (choice: LinkChoice) => Promise<Outcome>;
  onRemove: (id: string) => Promise<Outcome>;
  onOpen: (link: TaskLink) => void;
};

export default function TaskDetails(props: {
  task: Task;
  repeats: TaskRepeat;
  busy: boolean;
  tags: TaskTag[];
  place: { index: number; count: number };
  columns: { id: string; name: string }[];
  actions: DetailActions;
  refs: DetailRefs;
  checklist: ChecklistGroup;
  notes: NotesGroup;
  time: TimeGroup;
  links: LinkGroup;
}): React.JSX.Element {
  const { task, busy, actions } = props;
  const { deleteRef, editTagsRef, moveToRef } = props.refs;
  const description = task.description;
  const [converted, setConverted] = useState<Converted | null>(null);
  const [pickOpen, setPickOpen] = useState(false);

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
      <p className={styles.detailText}>{task.points !== null ? `Points: ${task.points}` : "Points: not set"}</p>
      {task.finishedOn !== null ? <p className={styles.detailText}>{finishedDetailsText(task.finishedOn)}</p> : null}
      {isActiveRepeat(props.repeats) ? <p className={styles.detailText}>{repeatsText(props.repeats)}</p> : null}
      {props.tags.length === 0 ? (
        <p className={styles.detailText}>{TAG_MESSAGES.noTags}</p>
      ) : (
        <TagChips tags={props.tags} />
      )}
      <div role="region" aria-label="Description" className={styles.description}>
        {body}
      </div>
      <TaskChecklist {...props.checklist} busy={busy} />
      <TaskNotes key={task.id} {...props.notes} busy={busy} />
      <TaskTime key={`time-${task.id}`} {...props.time} busy={busy} />
      <TaskLinks key={`links-${task.id}`} {...props.links} busy={busy} />
      <div role="group" aria-label="Move task" className={styles.moveGroup}>
        <button
          type="button"
          style={buttonStyle}
          disabled={busy || props.place.index === 0}
          onClick={() => {
            setPickOpen(false);
            actions.onMoveUp();
          }}
        >
          Move up
        </button>
        <button
          type="button"
          style={buttonStyle}
          disabled={busy || props.place.index === props.place.count - 1}
          onClick={() => {
            setPickOpen(false);
            actions.onMoveDown();
          }}
        >
          Move down
        </button>
        <button
          type="button"
          style={buttonStyle}
          disabled={busy}
          aria-expanded={pickOpen}
          ref={moveToRef}
          onClick={() => setPickOpen((current) => !current)}
        >
          Move to
        </button>
        {pickOpen ? (
          <div role="group" aria-label="Move to column" className={styles.moveColumns}>
            {props.columns.map((column) => (
              <button
                key={column.id}
                type="button"
                style={buttonStyle}
                disabled={column.id === task.columnId}
                aria-current={column.id === task.columnId ? "true" : undefined}
                onClick={() => {
                  setPickOpen(false);
                  actions.onMoveTo(column.id);
                }}
              >
                {column.name}
              </button>
            ))}
          </div>
        ) : null}
      </div>
      <div className={styles.actions}>
        <button type="button" style={buttonStyle} disabled={busy} onClick={actions.onEdit}>
          Edit task
        </button>
        <button type="button" style={buttonStyle} disabled={busy} onClick={actions.onEditTags} ref={editTagsRef}>
          Edit tags
        </button>
        <button type="button" style={buttonStyle} disabled={busy} onClick={actions.onDelete} ref={deleteRef}>
          Delete
        </button>
        <button type="button" style={buttonStyle} onClick={actions.onClose}>
          Close
        </button>
      </div>
    </div>
  );
}
