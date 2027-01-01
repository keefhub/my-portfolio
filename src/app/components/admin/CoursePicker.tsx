"use client";

import { useEffect, useId, useRef, useState } from "react";
import { ASK_MESSAGES } from "@/lib/admin/ask";
import { courseKey, type CourseGroup } from "@/lib/admin/notes";
import styles from "./ask.module.css";

// The course choice of the Ask form: a dropdown whose list can be filtered and holds any number of courses,
// and the picked courses as removable chips. Nothing picked means every note and post is searched.
export default function CoursePicker(props: {
  groups: CourseGroup[];
  picked: string[];
  onChange: (picked: string[]) => void;
  disabled: boolean;
}): React.JSX.Element {
  const { groups, picked, onChange, disabled } = props;
  const [openState, setOpen] = useState(false);
  const [filter, setFilter] = useState("");
  const [active, setActive] = useState(0);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const filterRef = useRef<HTMLInputElement | null>(null);
  const baseId = useId();
  const listId = baseId + "-list";
  const optionId = (index: number): string => baseId + "-option-" + index;

  // A busy form (an answer being written) shows the list closed.
  const open = openState && !disabled;
  const filterKey = courseKey(filter);
  const visible = groups.filter((group) => group.key.includes(filterKey));
  const labelOf = (key: string): string => groups.find((group) => group.key === key)?.label ?? key;

  // The picked courses are named in their chips, so the button only says how many there are.
  const summary = picked.length === 0 ? ASK_MESSAGES.allCourses : "Courses (" + picked.length + ")";

  const close = (focusTrigger: boolean): void => {
    setOpen(false);
    setFilter("");
    if (focusTrigger) triggerRef.current?.focus();
  };

  const toggle = (key: string): void => {
    onChange(picked.includes(key) ? picked.filter((entry) => entry !== key) : [...picked, key]);
  };

  // A click anywhere outside the picker closes the list.
  useEffect(() => {
    if (!open) return;
    const onPointer = (event: PointerEvent): void => {
      if (rootRef.current && !rootRef.current.contains(event.target as Node)) {
        setOpen(false);
        setFilter("");
      }
    };
    document.addEventListener("pointerdown", onPointer);
    return () => document.removeEventListener("pointerdown", onPointer);
  }, [open]);

  useEffect(() => {
    if (open) filterRef.current?.focus();
  }, [open]);

  const activeIndex = Math.min(active, Math.max(visible.length - 1, 0));

  const onFilterKey = (event: React.KeyboardEvent<HTMLInputElement>): void => {
    if (event.key === "ArrowDown") {
      event.preventDefault();
      setActive(visible.length === 0 ? 0 : (activeIndex + 1) % visible.length);
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      setActive(visible.length === 0 ? 0 : (activeIndex - 1 + visible.length) % visible.length);
    } else if (event.key === "Enter") {
      event.preventDefault();
      const group = visible[activeIndex];
      if (group) toggle(group.key);
    } else if (event.key === "Escape") {
      event.preventDefault();
      close(true);
    } else if (event.key === "Tab") {
      close(false);
    }
  };

  return (
    <div ref={rootRef} role="group" aria-label="Courses" className={styles.picker}>
      <button
        ref={triggerRef}
        type="button"
        className={styles.trigger}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={"Courses: " + summary}
        disabled={disabled || groups.length === 0}
        onClick={() => (open ? close(false) : setOpen(true))}
      >
        <span className={styles.triggerText}>{summary}</span>
        <span className={styles.caret} aria-hidden="true" />
      </button>
      {picked.length > 0 ? (
        <ul aria-label="Picked courses" className={styles.chips}>
          {picked.map((key) => {
            const label = labelOf(key);
            return (
              <li key={key} className={styles.chip}>
                <span className={styles.chipText}>{label}</span>
                <button
                  type="button"
                  className={styles.chipRemove}
                  aria-label={"Remove " + label}
                  disabled={disabled}
                  onClick={() => onChange(picked.filter((entry) => entry !== key))}
                >
                  ×
                </button>
              </li>
            );
          })}
        </ul>
      ) : null}
      {open ? (
        <div className={styles.popover}>
          <input
            ref={filterRef}
            type="text"
            role="combobox"
            aria-label="Filter courses"
            aria-expanded="true"
            aria-controls={listId}
            aria-autocomplete="list"
            aria-activedescendant={visible.length > 0 ? optionId(activeIndex) : undefined}
            placeholder="Filter courses"
            autoComplete="off"
            className={styles.filter}
            value={filter}
            onChange={(event) => {
              setFilter(event.target.value);
              setActive(0);
            }}
            onKeyDown={onFilterKey}
          />
          <ul id={listId} role="listbox" aria-label="Course options" aria-multiselectable="true" className={styles.options}>
            {visible.map((group, index) => {
              const selected = picked.includes(group.key);
              return (
                <li
                  key={group.key}
                  id={optionId(index)}
                  role="option"
                  aria-selected={selected}
                  className={styles.option + (index === activeIndex ? " " + styles.optionActive : "")}
                  onPointerDown={(event) => event.preventDefault()}
                  onPointerEnter={() => setActive(index)}
                  onClick={() => toggle(group.key)}
                >
                  <span className={styles.check} aria-hidden="true">
                    {selected ? "✓" : ""}
                  </span>
                  <span>{group.label}</span>
                </li>
              );
            })}
          </ul>
          {filterKey !== "" && visible.length === 0 ? (
            <p role="status" className={styles.panelNote}>
              No course matches
            </p>
          ) : null}
          <div className={styles.popoverFooter}>
            <button type="button" className={styles.linkButton} disabled={picked.length === 0} onClick={() => onChange([])}>
              Clear
            </button>
            <button type="button" className={styles.linkButton} onClick={() => close(true)}>
              Done
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}
