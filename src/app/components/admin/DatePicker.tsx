"use client";

import { useEffect, useRef, useState } from "react";
import { CalendarDays } from "lucide-react";
import {
  WEEKDAYS_MONDAY_FIRST,
  formatDay,
  isDayText,
  monthCells,
  monthTitle,
  shiftDay,
  shiftMonth,
  shiftYear,
  todayUtc,
} from "../../../lib/admin/calendar";
import { FieldError, fieldProps, inputStyle, labelStyle } from "./formParts";
import PickerSurface, { PickerHeader, type PickerCloseReason } from "./PickerSurface";
import styles from "./picker.module.css";

function mondayOf(day: string): string {
  const [y, m, d] = [Number(day.slice(0, 4)), Number(day.slice(5, 7)), Number(day.slice(8, 10))];
  const weekday = (new Date(Date.UTC(y, m - 1, d)).getUTCDay() + 6) % 7;
  return shiftDay(day, -weekday);
}

export default function DatePicker(props: {
  id: string;
  label: string;
  value: string;
  onChange: (iso: string) => void;
  disabled: boolean;
  error: string | undefined;
  errorId: string;
}): React.JSX.Element {
  const { id, label, value, onChange, disabled, error, errorId } = props;
  const [open, setOpen] = useState(false);
  const [view, setView] = useState("");
  const [focusDay, setFocusDay] = useState("");
  const [today, setToday] = useState("");
  const buttonRef = useRef<HTMLButtonElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const wantFocus = useRef(false);

  useEffect(() => {
    if (!wantFocus.current) return;
    wantFocus.current = false;
    wrapRef.current?.querySelector<HTMLElement>(`[data-day="${focusDay}"]`)?.focus();
  });

  function openCalendar(): void {
    if (disabled) return;
    const now = todayUtc();
    const start = isDayText(value) ? value : now;
    setToday(now);
    setView(start);
    setFocusDay(start);
    wantFocus.current = true;
    setOpen(true);
  }

  function closeCalendar(refocus: boolean): void {
    setOpen(false);
    if (refocus) buttonRef.current?.focus();
  }

  function onSurfaceClose(reason: PickerCloseReason): void {
    closeCalendar(reason === "escape");
  }

  function move(next: string): void {
    if (next === focusDay) return;
    setView(next);
    setFocusDay(next);
    wantFocus.current = true;
  }

  function stepTo(next: string): void {
    if (next === view) return;
    setView(next);
    setFocusDay(next);
  }

  function choose(day: string): void {
    if (day !== value) onChange(day);
    closeCalendar(true);
  }

  function onDayKey(event: React.KeyboardEvent<HTMLButtonElement>, day: string): void {
    let next: string | null = null;
    switch (event.key) {
      case "ArrowLeft":
        next = shiftDay(day, -1);
        break;
      case "ArrowRight":
        next = shiftDay(day, 1);
        break;
      case "ArrowUp":
        next = shiftDay(day, -7);
        break;
      case "ArrowDown":
        next = shiftDay(day, 7);
        break;
      case "Home":
        next = mondayOf(day);
        break;
      case "End":
        next = shiftDay(mondayOf(day), 6);
        break;
      case "PageUp":
        next = event.shiftKey ? shiftYear(day, -1) : shiftMonth(day, -1);
        break;
      case "PageDown":
        next = event.shiftKey ? shiftYear(day, 1) : shiftMonth(day, 1);
        break;
      default:
        return;
    }
    event.preventDefault();
    move(next);
  }

  const shown = isDayText(value) ? formatDay(value) : "Choose a date";

  return (
    <div style={labelStyle} className={styles.wrap} ref={wrapRef}>
      <span id={`${id}-label`}>{label}</span>
      <button
        type="button"
        id={id}
        ref={buttonRef}
        style={inputStyle}
        className={styles.trigger}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-labelledby={`${id}-label ${id}-value`}
        disabled={disabled}
        onClick={() => (open ? closeCalendar(false) : openCalendar())}
        {...fieldProps(errorId, error)}
      >
        <CalendarDays size={18} aria-hidden="true" />
        <span id={`${id}-value`}>{shown}</span>
      </button>
      <FieldError id={errorId} text={error} />
      <PickerSurface open={open} label="Choose a date" anchorRef={buttonRef} onClose={onSurfaceClose}>
        <PickerHeader
          title={monthTitle(view)}
          before={[
            { label: "Previous year", double: true, onStep: () => stepTo(shiftYear(view, -1)) },
            { label: "Previous month", onStep: () => stepTo(shiftMonth(view, -1)) },
          ]}
          after={[
            { label: "Next month", onStep: () => stepTo(shiftMonth(view, 1)) },
            { label: "Next year", double: true, onStep: () => stepTo(shiftYear(view, 1)) },
          ]}
        />
        <div className={styles.weekdays} aria-hidden="true">
          {WEEKDAYS_MONDAY_FIRST.map((name) => (
            <span key={name} className={styles.weekday}>
              {name}
            </span>
          ))}
        </div>
        <div className={styles.grid}>
          {monthCells(view).map((day) => {
            const outside = day.slice(0, 7) !== view.slice(0, 7);
            return (
              <button
                key={day}
                type="button"
                data-day={day}
                className={outside ? `${styles.day} ${styles.dayOutside}` : styles.day}
                aria-label={formatDay(day)}
                aria-pressed={day === value}
                aria-current={day === today ? "date" : undefined}
                tabIndex={day === focusDay ? 0 : -1}
                disabled={!isDayText(day)}
                onKeyDown={(event) => onDayKey(event, day)}
                onClick={() => choose(day)}
              >
                {Number(day.slice(8, 10))}
              </button>
            );
          })}
        </div>
      </PickerSurface>
    </div>
  );
}
