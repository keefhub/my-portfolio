"use client";

import { useId, useRef, useState } from "react";
import { FILTER_TEXTS, filterCountText, filtersActive, type FilterValues } from "@/lib/admin/taskFilter";
import { PRIORITY_LABELS, TASK_PRIORITIES } from "@/lib/admin/tasks";
import type { TaskTag } from "@/lib/admin/taskTags";
import { buttonProps, inputStyle, labelStyle } from "./formParts";
import styles from "./taskBoard.module.css";

export default function TaskFilters(props: {
  values: FilterValues;
  tags: readonly TaskTag[];
  matching: number;
  total: number;
  onChange: (next: FilterValues) => void;
  onClear: () => void;
}): React.JSX.Element {
  const { values, tags, matching, total, onChange, onClear } = props;
  const panelId = useId();
  const tagId = useId();
  const priorityId = useId();
  const searchId = useId();
  const buttonRef = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const active = filtersActive(values);

  return (
    <div
      role="group"
      aria-label={FILTER_TEXTS.groupLabel}
      style={{ position: "relative", display: "flex", flexWrap: "wrap", alignItems: "center", gap: 8, minWidth: 0 }}
      onKeyDown={(event) => {
        if (event.key === "Escape" && open) {
          setOpen(false);
          buttonRef.current?.focus();
        }
      }}
    >
      <button
        ref={buttonRef}
        type="button"
        {...buttonProps("secondary")}
        aria-expanded={open}
        aria-controls={panelId}
        onClick={() => setOpen(!open)}
      >
        {FILTER_TEXTS.button}
      </button>
      {open ? (
        <div
          role="group"
          aria-label={FILTER_TEXTS.choicesLabel}
          id={panelId}
          style={{
            position: "absolute",
            top: "100%",
            left: 0,
            zIndex: 20,
            width: "min(24rem, calc(100vw - 32px))",
            boxSizing: "border-box",
            display: "flex",
            flexDirection: "column",
            gap: 8,
            padding: 12,
            background: "var(--surface-alt)",
            border: "1px solid var(--border-strong)",
            borderRadius: "var(--radius-md)",
            boxShadow: "var(--shadow-lg)",
          }}
        >
          <div className={styles.label} style={labelStyle}>
            <label htmlFor={tagId}>{FILTER_TEXTS.tag}</label>
            <select
              id={tagId}
              className={styles.select}
              style={inputStyle}
              value={values.tagId ?? ""}
              onChange={(event) => onChange({ ...values, tagId: event.target.value === "" ? null : event.target.value })}
            >
              <option value="">{FILTER_TEXTS.allTags}</option>
              {tags.map((tag) => (
                <option key={tag.id} value={tag.id}>
                  {tag.name}
                </option>
              ))}
            </select>
          </div>
          <div className={styles.label} style={labelStyle}>
            <label htmlFor={priorityId}>{FILTER_TEXTS.priority}</label>
            <select
              id={priorityId}
              className={styles.select}
              style={inputStyle}
              value={values.priority === null ? "" : PRIORITY_LABELS[values.priority]}
              onChange={(event) =>
                onChange({
                  ...values,
                  priority: TASK_PRIORITIES.find((priority) => PRIORITY_LABELS[priority] === event.target.value) ?? null,
                })
              }
            >
              <option value="">{FILTER_TEXTS.allPriorities}</option>
              {TASK_PRIORITIES.map((priority) => (
                <option key={priority} value={PRIORITY_LABELS[priority]}>
                  {PRIORITY_LABELS[priority]}
                </option>
              ))}
            </select>
          </div>
          <label
            className={styles.label}
            style={{ ...labelStyle, flexDirection: "row", alignItems: "center", gap: 8, minHeight: 44 }}
          >
            <input
              type="checkbox"
              checked={values.overdue}
              onChange={(event) => onChange({ ...values, overdue: event.target.checked })}
            />
            {FILTER_TEXTS.overdue}
          </label>
          <div className={styles.label} style={labelStyle}>
            <label htmlFor={searchId}>{FILTER_TEXTS.search}</label>
            <input
              id={searchId}
              className={styles.input}
              style={inputStyle}
              type="text"
              autoComplete="off"
              value={values.text}
              onChange={(event) => onChange({ ...values, text: event.target.value })}
            />
          </div>
        </div>
      ) : null}
      <p role="status" style={{ margin: 0, color: "var(--foreground)", overflowWrap: "anywhere" }}>
        {active ? (
          <>
            <span>{filterCountText(matching, total)}</span>
            {matching === 0 ? (
              <>
                {" "}
                <span>{FILTER_TEXTS.noMatch}</span>
              </>
            ) : null}
          </>
        ) : null}
      </p>
      {active ? (
        <button
          type="button"
          {...buttonProps("secondary")}
          onClick={() => {
            onClear();
            buttonRef.current?.focus();
          }}
        >
          {FILTER_TEXTS.clear}
        </button>
      ) : null}
    </div>
  );
}
