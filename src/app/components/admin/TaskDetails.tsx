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
import TaskLinks from "./TaskLinks";
import TaskNotes from "./TaskNotes";
import TaskTime from "./TaskTime";
import styles from "./taskBoard.module.css";

type ItemOutcome = { ok: true } | { ok: false; message: string };

type Converted = { source: string; html: string; failed: boolean };

export default function TaskDetails(props: {
  task: Task;
  repeats: TaskRepeat;
  busy: boolean;
  onEdit: () => void;
  onClose: () => void;
  onDelete: () => void;
  deleteRef: React.Ref<HTMLButtonElement>;
  tags: TaskTag[];
  onEditTags: () => void;
  editTagsRef: React.Ref<HTMLButtonElement>;
  place: { index: number; count: number };
  columns: { id: string; name: string }[];
  onMoveUp: () => void;
  onMoveDown: () => void;
  onMoveTo: (columnId: string) => void;
  moveToRef: React.Ref<HTMLButtonElement>;
  items: ChecklistItem[];
  onAddItem: (text: string) => Promise<ItemOutcome>;
  onSetItemDone: (id: string, done: boolean) => Promise<ItemOutcome>;
  onChangeItemText: (id: string, text: string) => Promise<ItemOutcome>;
  onRemoveItem: (id: string) => Promise<ItemOutcome>;
  notes: TaskNote[];
  onAddNote: (text: string) => Promise<ItemOutcome>;
  onChangeNote: (id: string, text: string) => Promise<ItemOutcome>;
  onRemoveNote: (id: string) => Promise<ItemOutcome>;
  timeEntries: TimeEntry[];
  timer: TaskTimer | null;
  clock: TimeClock;
  onStartTimer: () => Promise<ItemOutcome>;
  onStopTimer: () => Promise<ItemOutcome>;
  onAddTime: (minutes: number, date: string) => Promise<ItemOutcome>;
  onRemoveTime: (id: string) => Promise<ItemOutcome>;
  linkGroup?: {
    links: TaskLink[] | null;
    onLoadChoices: () => Promise<LinkChoice[]>;
    onAdd: (choice: LinkChoice) => Promise<ItemOutcome>;
    onRemove: (id: string) => Promise<ItemOutcome>;
    onOpen: (link: TaskLink) => void;
  };
}): React.JSX.Element {
  const { task, busy, deleteRef, editTagsRef, moveToRef } = props;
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
      <TaskChecklist
        items={props.items}
        busy={busy}
        onAdd={props.onAddItem}
        onSetDone={props.onSetItemDone}
        onChangeText={props.onChangeItemText}
        onRemove={props.onRemoveItem}
      />
      <TaskNotes
        key={task.id}
        notes={props.notes}
        busy={busy}
        onAdd={props.onAddNote}
        onChangeText={props.onChangeNote}
        onRemove={props.onRemoveNote}
      />
      <TaskTime
        key={`time-${task.id}`}
        entries={props.timeEntries}
        timer={props.timer}
        clock={props.clock}
        busy={busy}
        onStart={props.onStartTimer}
        onStop={props.onStopTimer}
        onAdd={props.onAddTime}
        onRemove={props.onRemoveTime}
      />
      {props.linkGroup ? (
        <TaskLinks
          key={`links-${task.id}`}
          links={props.linkGroup.links}
          busy={busy}
          onLoadChoices={props.linkGroup.onLoadChoices}
          onAdd={props.linkGroup.onAdd}
          onRemove={props.linkGroup.onRemove}
          onOpen={props.linkGroup.onOpen}
        />
      ) : null}
      <div role="group" aria-label="Move task" className={styles.moveGroup}>
        <button
          type="button"
          style={buttonStyle}
          disabled={busy || props.place.index === 0}
          onClick={() => {
            setPickOpen(false);
            props.onMoveUp();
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
            props.onMoveDown();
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
                  props.onMoveTo(column.id);
                }}
              >
                {column.name}
              </button>
            ))}
          </div>
        ) : null}
      </div>
      <div className={styles.actions}>
        <button type="button" style={buttonStyle} disabled={busy} onClick={props.onEdit}>
          Edit task
        </button>
        <button type="button" style={buttonStyle} disabled={busy} onClick={props.onEditTags} ref={editTagsRef}>
          Edit tags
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
