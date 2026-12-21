"use client";

import { saveLabel } from "@/lib/admin/formWords";
import { useEffect, useId, useRef, useState } from "react";
import { LIST_MESSAGES } from "@/lib/admin/list";
import {
  ALL_TASKS_LABEL,
  SHOW_SPRINT_LABEL,
  SPRINT_MESSAGES,
  sprintDeleteQuestion,
  sprintRangeText,
  type SprintField,
  type SprintValues,
  type TaskSprint,
} from "@/lib/admin/taskSprints";
import DatePicker from "./DatePicker";
import { buttonProps, FieldError, fieldProps, inputStyle, labelStyle, Notice, plainTextStyle } from "./formParts";
import styles from "./taskBoard.module.css";

export type SprintFormErrors = Partial<Record<SprintField, string>>;
export type SprintOutcome = { ok: true } | { ok: false; errors: SprintFormErrors; message: string | undefined };

function SprintForm(props: {
  busy: boolean;
  onSubmit: (values: SprintValues) => Promise<SprintOutcome>;
  onClose: () => void;
}): React.JSX.Element {
  const { busy } = props;
  const [name, setName] = useState("");
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const [errors, setErrors] = useState<SprintFormErrors>({});
  const [message, setMessage] = useState<string | undefined>(undefined);
  const nameId = useId();
  const nameErrorId = useId();
  const startId = useId();
  const startErrorId = useId();
  const endId = useId();
  const endErrorId = useId();
  const nameRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    nameRef.current?.focus();
  }, []);

  return (
    <form
      noValidate
      aria-label="New sprint"
      className={styles.form}
      style={{ flexBasis: "100%" }}
      onSubmit={(event) => {
        event.preventDefault();
        if (busy) return;
        void props.onSubmit({ name, startDate, endDate }).then((result) => {
          if (result.ok) return;
          setErrors(result.errors);
          setMessage(result.message);
        });
      }}
    >
      <label htmlFor={nameId} className={styles.label} style={labelStyle}>
        Sprint name
      </label>
      <FieldError id={nameErrorId} text={errors.name} />
      <input
        ref={nameRef}
        id={nameId}
        type="text"
        className={styles.input}
        style={inputStyle}
        value={name}
        onChange={(event) => setName(event.target.value)}
        {...fieldProps(nameErrorId, errors.name)}
      />
      <DatePicker
        id={startId}
        label="Start date"
        value={startDate}
        onChange={setStartDate}
        disabled={false}
        error={errors.startDate}
        errorId={startErrorId}
      />
      <DatePicker
        id={endId}
        label="End date"
        value={endDate}
        onChange={setEndDate}
        disabled={false}
        error={errors.endDate}
        errorId={endErrorId}
      />
      {message !== undefined ? <Notice kind="alert" text={message} /> : null}
      <div className={styles.actions}>
        <button type="submit" {...buttonProps("secondary")} disabled={busy}>
          {saveLabel("sprint")}
        </button>
        <button type="button" {...buttonProps("secondary")} onClick={props.onClose}>
          {LIST_MESSAGES.cancel}
        </button>
      </div>
    </form>
  );
}

export default function SprintPanel(props: {
  sprints: TaskSprint[];
  taskCounts: Record<string, number>;
  open: { kind: "add" } | { kind: "delete"; id: string } | null;
  busy: boolean;
  deleteMessage: string | undefined;
  addRef: React.Ref<HTMLButtonElement>;
  onOpenAdd: () => void;
  onOpenDelete: (id: string) => void;
  onClose: () => void;
  onSubmit: (values: SprintValues) => Promise<SprintOutcome>;
  onConfirmDelete: (id: string) => void;
  view: string | null;
  onView: (sprintId: string | null) => void;
  note: string;
  onBurndown?: () => void;
  burndownRef?: React.Ref<HTMLButtonElement>;
}): React.JSX.Element {
  const { sprints, taskCounts, open, busy, deleteMessage, addRef, onOpenAdd, onOpenDelete, onClose, onSubmit, onConfirmDelete, view, onView, note, onBurndown, burndownRef } = props;
  const viewId = useId();
  return (
    <div role="group" aria-label="Sprint planning" style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 8, minWidth: 0, flex: "1 1 auto" }}>
      <label htmlFor={viewId} className={styles.label} style={{ ...labelStyle, minWidth: 0 }}>
        {SHOW_SPRINT_LABEL}
      </label>
      <select
        id={viewId}
        className={styles.select}
        style={{ ...inputStyle, width: "auto", minWidth: 0, maxWidth: "100%" }}
        disabled={busy}
        value={view ?? ""}
        onChange={(event) => onView(event.target.value === "" ? null : event.target.value)}
      >
        <option value="">{ALL_TASKS_LABEL}</option>
        {sprints.map((sprint) => (
          <option key={sprint.id} value={sprint.id}>
            {sprint.name}
          </option>
        ))}
      </select>
      <div className={styles.actions}>
        <button
          type="button"
          {...buttonProps("secondary")}
          disabled={busy}
          aria-expanded={open?.kind === "add"}
          ref={addRef}
          onClick={onOpenAdd}
        >
          Add sprint
        </button>
        {view !== null && onBurndown !== undefined ? (
          <button type="button" {...buttonProps("secondary")} ref={burndownRef} onClick={onBurndown}>
            Burndown
          </button>
        ) : null}
      </div>
      {open?.kind === "add" ? (
        <SprintForm key="sprint-form" busy={busy} onSubmit={onSubmit} onClose={onClose} />
      ) : null}
      {sprints.length === 0 ? (
        <p className={styles.note} style={{ minWidth: 0 }}>{SPRINT_MESSAGES.empty}</p>
      ) : (
        <ul aria-label="Sprints" className={styles.tagList} style={{ flexBasis: "100%" }}>
          {sprints.map((sprint) => (
            <li key={sprint.id} className={styles.tagRow}>
              <span style={plainTextStyle}>{sprint.name}</span>
              <span style={plainTextStyle}>{sprintRangeText(sprint)}</span>
              <button
                type="button"
                {...buttonProps("secondary")}
                disabled={busy}
                onClick={() => props.onOpenDelete(sprint.id)}
              >
                Delete
              </button>
              {open?.kind === "delete" && open.id === sprint.id ? (
                <div role="group" aria-label="Confirm delete sprint" className={styles.confirm} style={{ flexBasis: "100%" }}>
                  <p className={styles.question}>{sprintDeleteQuestion(sprint.name, taskCounts[sprint.id] ?? 0)}</p>
                  {deleteMessage !== undefined ? <Notice kind="alert" text={deleteMessage} /> : null}
                  <div className={styles.actions}>
                    <button type="button" {...buttonProps("secondary")} disabled={busy} onClick={onClose}>
                      {LIST_MESSAGES.cancel}
                    </button>
                    <button
                      type="button"
                      {...buttonProps("secondary")}
                      disabled={busy}
                      onClick={() => props.onConfirmDelete(sprint.id)}
                    >
                      Confirm delete sprint
                    </button>
                  </div>
                </div>
              ) : null}
            </li>
          ))}
        </ul>
      )}
      <p role="status" className={styles.note} style={{ minWidth: 0, overflowWrap: "anywhere" }}>
        {note}
      </p>
    </div>
  );
}
