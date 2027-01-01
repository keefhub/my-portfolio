"use client";

import { useEffect, useId, useState } from "react";
import { Pencil, Tag, Trash2, X } from "lucide-react";
import { formatDay } from "@/lib/admin/calendar";
import { finishedDetailsText, PRIORITY_LABELS, type Task } from "@/lib/admin/tasks";
import { isActiveRepeat, repeatsText, type TaskRepeat } from "@/lib/admin/taskRepeat";
import { TAG_MESSAGES, type TaskTag } from "@/lib/admin/taskTags";
import { markdownToHtml } from "@/lib/markdown";
import PostBody from "@/app/components/blog/PostBody";
import { buttonProps, buttonClass } from "./formParts";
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
import windowStyles from "./formWindow.module.css";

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

  const column = props.columns.find((item) => item.id === task.columnId);
  const descriptionId = useId();
  const moveId = useId();

  return (
    <div role="group" aria-label="Task details" className={windowStyles.modalGroup}>
      <header className={windowStyles.modalHeader}>
        <div className={styles.modalHeading}>
          {column !== undefined ? <p className={styles.modalCrumb}>{column.name}</p> : null}
          <h4 className={windowStyles.modalTitle}>{task.title}</h4>
        </div>
        <button type="button" className={windowStyles.modalClose} aria-label="Close" onClick={actions.onClose}>
          <X size={20} aria-hidden="true" />
        </button>
      </header>
      <div className={windowStyles.modalBody}>
        <div className={styles.propertyBar}>
          <p className={styles.property} data-priority={task.priority}>
            Priority: {PRIORITY_LABELS[task.priority]}
          </p>
          <p className={styles.property}>{task.dueDate !== null ? `Due: ${formatDay(task.dueDate)}` : "No due date"}</p>
          <p className={styles.property}>{task.points !== null ? `Points: ${task.points}` : "Points: not set"}</p>
          {task.finishedOn !== null ? <p className={styles.property}>{finishedDetailsText(task.finishedOn)}</p> : null}
          {isActiveRepeat(props.repeats) ? <p className={styles.property}>{repeatsText(props.repeats)}</p> : null}
          {props.tags.length === 0 ? (
            <p className={styles.propertyQuiet}>{TAG_MESSAGES.noTags}</p>
          ) : (
            <TagChips tags={props.tags} />
          )}
        </div>
        <div className={styles.modalGrid}>
          <div className={styles.modalMain}>
            <section role="region" aria-labelledby={descriptionId} className={`${styles.section} ${styles.description}`}>
              <p id={descriptionId} className={styles.sectionTitle}>
                Description
              </p>
              {body}
            </section>
            <section className={styles.section}>
              <TaskChecklist {...props.checklist} busy={busy} />
            </section>
            <section className={styles.section}>
              <TaskNotes key={task.id} {...props.notes} busy={busy} />
            </section>
          </div>
          <div className={styles.modalSide}>
            <section className={styles.section}>
              <TaskTime key={`time-${task.id}`} {...props.time} busy={busy} />
            </section>
            <section className={styles.section}>
              <TaskLinks key={`links-${task.id}`} {...props.links} busy={busy} />
            </section>
            <section className={styles.section}>
              <div role="group" aria-labelledby={moveId} className={styles.moveSection}>
                <p id={moveId} className={styles.sectionTitle}>
                  Move task
                </p>
                <div className={styles.moveGroup}>
                  <button
                    type="button"
                    {...buttonProps("secondary")}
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
                    {...buttonProps("secondary")}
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
                    {...buttonProps("secondary")}
                    disabled={busy}
                    aria-expanded={pickOpen}
                    ref={moveToRef}
                    onClick={() => setPickOpen((current) => !current)}
                  >
                    Move to
                  </button>
                  {pickOpen ? (
                    <div role="group" aria-label="Move to column" className={styles.moveColumns}>
                      {props.columns.map((item) => (
                        <button
                          key={item.id}
                          type="button"
                          {...buttonProps("secondary")}
                          disabled={item.id === task.columnId}
                          aria-current={item.id === task.columnId ? "true" : undefined}
                          onClick={() => {
                            setPickOpen(false);
                            actions.onMoveTo(item.id);
                          }}
                        >
                          {item.name}
                        </button>
                      ))}
                    </div>
                  ) : null}
                </div>
              </div>
            </section>
          </div>
        </div>
      </div>
      <footer className={windowStyles.modalFooter}>
        <button type="button" {...buttonProps("secondary")} className={buttonClass("secondary", styles.footerButton)} disabled={busy} onClick={actions.onEdit}>
          <Pencil size={16} aria-hidden="true" />
          Edit task
        </button>
        <button
          type="button"
          {...buttonProps("secondary")}
          className={buttonClass("secondary", styles.footerButton)}
          disabled={busy}
          onClick={actions.onEditTags}
          ref={editTagsRef}
        >
          <Tag size={16} aria-hidden="true" />
          Edit tags
        </button>
        <button
          type="button"
          {...buttonProps("secondary")}
          style={{ borderColor: "var(--accent-secondary)" }}
          className={buttonClass("secondary", `${styles.footerButton} ${styles.footerDelete}`)}
          disabled={busy}
          onClick={actions.onDelete}
          ref={deleteRef}
        >
          <Trash2 size={16} aria-hidden="true" />
          Delete
        </button>
      </footer>
    </div>
  );
}
