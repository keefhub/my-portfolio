"use client";

import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { saveLabel } from "@/lib/admin/formWords";
import { LIST_MESSAGES } from "@/lib/admin/list";
import {
  PRIORITY_LABELS,
  TASK_PRIORITIES,
  isTaskPriority,
  type TaskField,
  type TaskFormValues,
} from "@/lib/admin/tasks";
import { isTaskRepeat, REPEAT_LABELS, REPEATS_LABEL, TASK_REPEATS } from "@/lib/admin/taskRepeat";
import { NO_SPRINT_LABEL, SPRINT_FIELD_LABEL, type TaskSprint } from "@/lib/admin/taskSprints";
import DatePicker from "./DatePicker";
import { buttonProps, ErrorMessage, fieldProps, FieldError, inputStyle, labelStyle, Notice, textareaStyle } from "./formParts";
import styles from "./taskBoard.module.css";

export type TaskFormErrors = Partial<Record<TaskField, string>>;

export default function TaskForm(props: {
  label: string;
  initial: TaskFormValues;
  busy: boolean;
  errors: TaskFormErrors;
  sprints: TaskSprint[];
  message: string | undefined;
  onSubmit: (values: TaskFormValues) => void;
  onCancel: () => void;
  formId?: string;
  onDirtyChange?: (dirty: boolean) => void;
}): React.JSX.Element {
  const { label, busy, errors, message } = props;
  const [values, setValues] = useState<TaskFormValues>(props.initial);
  const titleId = useId();
  const titleErrorId = useId();
  const descriptionId = useId();
  const descriptionErrorId = useId();
  const priorityId = useId();
  const pointsId = useId();
  const pointsErrorId = useId();
  const dateId = useId();
  const dateErrorId = useId();
  const repeatsId = useId();
  const sprintId = useId();
  const titleRef = useRef<HTMLInputElement>(null);

  const { onDirtyChange, initial } = props;
  useLayoutEffect(() => {
    onDirtyChange?.((Object.keys(initial) as (keyof TaskFormValues)[]).some((key) => values[key] !== initial[key]));
  }, [values, initial, onDirtyChange]);

  useEffect(() => {
    titleRef.current?.focus();
  }, []);

  return (
    <form
      id={props.formId}
      noValidate
      aria-label={label}
      className={styles.form}
      onSubmit={(event) => {
        event.preventDefault();
        props.onSubmit(values);
      }}
    >
      <label htmlFor={titleId} className={styles.label} style={labelStyle}>
        Title
      </label>
      <FieldError id={titleErrorId} text={errors.title} />
      <input
        ref={titleRef}
        id={titleId}
        type="text"
        className={styles.input}
        style={inputStyle}
        value={values.title}
        onChange={(event) => setValues({ ...values, title: event.target.value })}
        {...fieldProps(titleErrorId, errors.title)}
      />
      <label htmlFor={descriptionId} className={styles.label} style={labelStyle}>
        Description
      </label>
      <FieldError id={descriptionErrorId} text={errors.description} />
      <textarea
        id={descriptionId}
        className={styles.input}
        style={textareaStyle}
        value={values.description}
        onChange={(event) => setValues({ ...values, description: event.target.value })}
        {...fieldProps(descriptionErrorId, errors.description)}
      />
      <label htmlFor={priorityId} className={styles.label} style={labelStyle}>
        Priority
      </label>
      <select
        id={priorityId}
        className={styles.select}
        style={inputStyle}
        value={values.priority}
        onChange={(event) => {
          const next = event.target.value;
          if (isTaskPriority(next)) setValues({ ...values, priority: next });
        }}
      >
        {TASK_PRIORITIES.map((priority) => (
          <option key={priority} value={priority}>
            {PRIORITY_LABELS[priority]}
          </option>
        ))}
      </select>
      <label htmlFor={pointsId} className={styles.label} style={labelStyle}>
        Points
      </label>
      {errors.points ? (
        <ErrorMessage text={errors.points} id={pointsErrorId} />
      ) : null}
      <input
        id={pointsId}
        type="text"
        inputMode="numeric"
        className={styles.input}
        style={inputStyle}
        value={values.points}
        onChange={(event) => setValues({ ...values, points: event.target.value })}
        {...fieldProps(pointsErrorId, errors.points)}
      />
      <DatePicker
        id={dateId}
        label="Due date"
        value={values.dueDate}
        onChange={(iso) => setValues({ ...values, dueDate: iso })}
        disabled={false}
        error={errors.dueDate}
        errorId={dateErrorId}
      />
      {values.dueDate !== "" ? (
        <div className={styles.actions}>
          <button type="button" {...buttonProps("secondary")} onClick={() => setValues({ ...values, dueDate: "" })}>
            Clear due date
          </button>
        </div>
      ) : null}
      <label htmlFor={repeatsId} className={styles.label} style={labelStyle}>
        {REPEATS_LABEL}
      </label>
      <select
        id={repeatsId}
        className={styles.select}
        style={inputStyle}
        value={values.repeats}
        onChange={(event) => {
          const next = event.target.value;
          if (isTaskRepeat(next)) setValues({ ...values, repeats: next });
        }}
      >
        {TASK_REPEATS.map((period) => (
          <option key={period} value={period}>
            {REPEAT_LABELS[period]}
          </option>
        ))}
      </select>
      <label htmlFor={sprintId} className={styles.label} style={labelStyle}>
        {SPRINT_FIELD_LABEL}
      </label>
      <select
        id={sprintId}
        className={styles.select}
        style={inputStyle}
        value={props.sprints.some((sprint) => sprint.id === values.sprintId) ? values.sprintId : ""}
        onChange={(event) => setValues({ ...values, sprintId: event.target.value })}
      >
        <option value="">{NO_SPRINT_LABEL}</option>
        {props.sprints.map((sprint) => (
          <option key={sprint.id} value={sprint.id}>
            {sprint.name}
          </option>
        ))}
      </select>
      {message !== undefined ? <Notice kind="alert" text={message} /> : null}
      {props.formId === undefined ? (
        <div className={styles.actions}>
          <button type="submit" {...buttonProps("secondary")} disabled={busy}>
            {saveLabel("task")}
          </button>
          <button type="button" {...buttonProps("secondary")} onClick={props.onCancel}>
            {LIST_MESSAGES.cancel}
          </button>
        </div>
      ) : null}
    </form>
  );
}
