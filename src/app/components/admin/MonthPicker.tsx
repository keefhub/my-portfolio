"use client";

import { useEffect, useRef, useState } from "react";
import { CalendarDays } from "lucide-react";
import {
  currentMonthUtc,
  formatMonth,
  isMonthText,
  monthLabel,
  monthYear,
  monthsOfYear,
  shiftMonthText,
} from "../../../lib/admin/months";
import { FieldError, fieldProps, inputStyle, labelStyle } from "./formParts";
import PickerSurface, { PickerHeader, type PickerCloseReason } from "./PickerSurface";
import styles from "./picker.module.css";

export default function MonthPicker(props: {
  id: string;
  label: string;
  dialogLabel: string;
  value: string;
  onChange: (month: string) => void;
  disabled: boolean;
  error: string | undefined;
  errorId: string;
  reasonFor: (month: string) => string | null;
  opensOn: () => string;
}): React.JSX.Element {
  const { id, label, dialogLabel, value, onChange, disabled, error, errorId, reasonFor, opensOn } =
    props;
  const [open, setOpen] = useState(false);
  const [view, setView] = useState("");
  const [focusMonth, setFocusMonth] = useState("");
  const [note, setNote] = useState("");
  const buttonRef = useRef<HTMLButtonElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const wantFocus = useRef(false);

  useEffect(() => {
    if (!wantFocus.current) return;
    wantFocus.current = false;
    wrapRef.current?.querySelector<HTMLElement>(`[data-month="${focusMonth}"]`)?.focus();
  });

  function openPicker(): void {
    if (disabled) return;
    const start = isMonthText(value) ? value : opensOn();
    setView(start);
    setFocusMonth(start);
    setNote("");
    wantFocus.current = true;
    setOpen(true);
  }

  function closePicker(refocus: boolean): void {
    setOpen(false);
    if (refocus) buttonRef.current?.focus();
  }

  function onSurfaceClose(reason: PickerCloseReason): void {
    closePicker(reason === "escape");
  }

  function move(next: string): void {
    if (next === focusMonth) return;
    setView(next);
    setFocusMonth(next);
    setNote("");
    wantFocus.current = true;
  }

  function stepYear(months: number): void {
    const next = shiftMonthText(view, months);
    if (next === view) return;
    setView(next);
    setFocusMonth(next);
    setNote("");
  }

  function choose(month: string): void {
    const reason = reasonFor(month);
    if (reason !== null) {
      setNote(reason);
      return;
    }
    if (month !== value) onChange(month);
    setNote("");
    closePicker(true);
  }

  function onMonthKey(event: React.KeyboardEvent<HTMLButtonElement>, month: string): void {
    let next: string;
    switch (event.key) {
      case "ArrowLeft":
        next = shiftMonthText(month, -1);
        break;
      case "ArrowRight":
        next = shiftMonthText(month, 1);
        break;
      case "ArrowUp":
        next = shiftMonthText(month, -3);
        break;
      case "ArrowDown":
        next = shiftMonthText(month, 3);
        break;
      case "Home":
        next = `${month.slice(0, 4)}-01`;
        break;
      case "End":
        next = `${month.slice(0, 4)}-12`;
        break;
      case "PageUp":
        next = shiftMonthText(month, -12);
        break;
      case "PageDown":
        next = shiftMonthText(month, 12);
        break;
      default:
        return;
    }
    event.preventDefault();
    move(next);
  }

  const shown = isMonthText(value) ? formatMonth(value) : "Choose a month";
  const current = open ? currentMonthUtc() : "";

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
        onClick={() => (open ? closePicker(false) : openPicker())}
        {...fieldProps(errorId, error)}
      >
        <CalendarDays size={18} aria-hidden="true" />
        <span id={`${id}-value`}>{shown}</span>
      </button>
      <FieldError id={errorId} text={error} />
      <PickerSurface open={open} label={dialogLabel} anchorRef={buttonRef} onClose={onSurfaceClose}>
        <PickerHeader
          title={String(monthYear(view))}
          before={[{ label: "Previous year", onStep: () => stepYear(-12) }]}
          after={[{ label: "Next year", onStep: () => stepYear(12) }]}
        />
        <div className={styles.months}>
          {monthsOfYear(monthYear(view)).map((month) => (
            <button
              key={month}
              type="button"
              data-month={month}
              className={styles.month}
              aria-label={formatMonth(month)}
              aria-pressed={month === value}
              aria-current={month === current ? "date" : undefined}
              aria-disabled={reasonFor(month) !== null ? "true" : undefined}
              tabIndex={month === focusMonth ? 0 : -1}
              onKeyDown={(event) => onMonthKey(event, month)}
              onClick={() => choose(month)}
            >
              {monthLabel(month)}
            </button>
          ))}
        </div>
        <p className={styles.monthNote} aria-live="polite" aria-atomic="true">
          {note}
        </p>
      </PickerSurface>
    </div>
  );
}
