"use client";

import { useEffect, useId, useRef, useState } from "react";
import {
  TIME_MESSAGES,
  checkEntryDay,
  dayOfMs,
  elapsedMinutes,
  formatMinutes,
  minutesFromText,
  timeDeleteQuestion,
  timeProblemMessage,
  timeSpentText,
  timerRunningText,
  totalMinutes,
  type TaskTimer,
  type TimeClock,
  type TimeEntry,
} from "@/lib/admin/taskTime";
import { formatDay } from "@/lib/admin/calendar";
import { LIST_MESSAGES } from "@/lib/admin/list";
import { buttonStyle, inputStyle, labelStyle } from "./formParts";
import styles from "./taskBoard.module.css";

type Outcome = { ok: true } | { ok: false; message: string };

type Props = {
  entries: TimeEntry[];
  timer: TaskTimer | null;
  clock: TimeClock;
  busy: boolean;
  onStart: () => Promise<Outcome>;
  onStop: () => Promise<Outcome>;
  onAdd: (minutes: number, date: string) => Promise<Outcome>;
  onRemove: (id: string) => Promise<Outcome>;
};

// The control to focus once an action has settled and the board is no longer busy.
type FocusTarget = { kind: "timer" } | { kind: "minutes" } | { kind: "confirmCancel" } | { kind: "remove"; id: string };

const TICK_MS = 15000;

export default function TaskTime(props: Props): React.JSX.Element {
  const { entries, timer, clock, busy, onStart, onStop, onAdd, onRemove } = props;
  const headingId = useId();
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [minutesText, setMinutesText] = useState("");
  const [dateText, setDateText] = useState(() => dayOfMs(clock.serverMs + (Date.now() - clock.clientMs)));
  const [removing, setRemoving] = useState<string | null>(null);
  const [alertText, setAlertText] = useState<string | null>(null);

  const pendingFocus = useRef<FocusTarget | null>(null);
  const timerRef = useRef<HTMLButtonElement | null>(null);
  const minutesRef = useRef<HTMLInputElement | null>(null);
  const confirmCancelRef = useRef<HTMLButtonElement | null>(null);
  const [removeNodes] = useState(() => new Map<string, HTMLButtonElement>());

  const running = timer !== null;
  useEffect(() => {
    if (!running) return;
    const handle = setInterval(() => setNowMs(Date.now()), TICK_MS);
    return () => clearInterval(handle);
  }, [running]);

  useEffect(() => {
    const target = pendingFocus.current;
    if (target === null || busy) return;
    let element: HTMLElement | null | undefined = null;
    switch (target.kind) {
      case "timer":
        element = timerRef.current;
        break;
      case "minutes":
        element = minutesRef.current;
        break;
      case "confirmCancel":
        element = confirmCancelRef.current;
        break;
      case "remove":
        element = removeNodes.get(target.id);
        break;
    }
    // Keep the target until its element is on the page, so an early idle render does not drop it.
    if (!element) return;
    pendingFocus.current = null;
    element.focus();
  }, [busy, entries, timer, removing, alertText, removeNodes]);

  const removingEntry = removing === null ? undefined : entries.find((entry) => entry.id === removing);
  const removeOpen = removingEntry !== undefined;

  function bind(id: string): (node: HTMLButtonElement | null) => void {
    return (node) => {
      if (node) removeNodes.set(id, node);
      else removeNodes.delete(id);
    };
  }

  async function toggleTimer(): Promise<void> {
    if (busy) return;
    setAlertText(null);
    pendingFocus.current = { kind: "timer" };
    const result = await (timer === null ? onStart() : onStop());
    if (!result.ok) setAlertText(result.message);
  }

  async function submitAdd(event: React.FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    if (busy) return;
    setAlertText(null);
    const minutes = minutesFromText(minutesText);
    if (!minutes.ok) {
      setAlertText(timeProblemMessage(minutes.problem));
      return;
    }
    const day = checkEntryDay(dateText, null);
    if (!day.ok) {
      setAlertText(timeProblemMessage(day.problem));
      return;
    }
    pendingFocus.current = { kind: "minutes" };
    const result = await onAdd(minutes.minutes, day.day);
    if (result.ok) setMinutesText("");
    else setAlertText(result.message);
  }

  function openRemove(entry: TimeEntry): void {
    if (busy) return;
    setAlertText(null);
    setRemoving(entry.id);
    pendingFocus.current = { kind: "confirmCancel" };
  }

  function cancelRemove(id: string): void {
    if (busy) return;
    setAlertText(null);
    setRemoving(null);
    pendingFocus.current = { kind: "remove", id };
  }

  async function confirmRemove(id: string): Promise<void> {
    if (busy) return;
    setAlertText(null);
    const result = await onRemove(id);
    if (result.ok) {
      pendingFocus.current = { kind: "minutes" };
      setRemoving(null);
    } else {
      setAlertText(result.message);
    }
  }

  function renderEntry(entry: TimeEntry): React.JSX.Element {
    const duration = formatMinutes(entry.minutes);
    return (
      <li key={entry.id} className={styles.timeRow}>
        <div className={styles.timeRowText}>
          <time dateTime={entry.date}>{formatDay(entry.date)}</time>
        </div>
        <p className={styles.timeRowText}>{duration}</p>
        <div className={styles.timeButtons}>
          <button
            ref={bind(entry.id)}
            type="button"
            style={buttonStyle}
            aria-label={`Delete time entry ${duration}`}
            disabled={busy}
            onClick={() => openRemove(entry)}
          >
            Delete
          </button>
        </div>
        {removingEntry !== undefined && removingEntry.id === entry.id ? (
          <div
            role="group"
            aria-label="Confirm time entry deletion"
            className={styles.timeConfirm}
            onKeyDown={(event) => {
              if (event.key === "Escape" && !busy) {
                event.stopPropagation();
                cancelRemove(entry.id);
              }
            }}
          >
            <p className={styles.timeRowText}>{timeDeleteQuestion(entry)}</p>
            {alertText !== null ? (
              <p role="alert" className={styles.timeAlert}>
                {alertText}
              </p>
            ) : null}
            <div className={styles.timeButtons}>
              <button
                ref={confirmCancelRef}
                type="button"
                style={buttonStyle}
                disabled={busy}
                onClick={() => cancelRemove(entry.id)}
              >
                {LIST_MESSAGES.cancel}
              </button>
              <button type="button" style={buttonStyle} disabled={busy} onClick={() => void confirmRemove(entry.id)}>
                Delete this entry
              </button>
            </div>
          </div>
        ) : null}
      </li>
    );
  }

  return (
    <div role="group" aria-labelledby={headingId} className={styles.timeGroup}>
      <p id={headingId} className={styles.timeText}>
        Time tracking
      </p>
      <p className={styles.timeText}>{timeSpentText(totalMinutes(entries))}</p>
      {timer !== null ? (
        <p className={styles.timeText}>{timerRunningText(elapsedMinutes(timer.startedAt, clock, nowMs))}</p>
      ) : null}
      <div className={styles.timeButtons}>
        <button ref={timerRef} type="button" style={buttonStyle} disabled={busy} onClick={() => void toggleTimer()}>
          {timer === null ? "Start timer" : "Stop timer"}
        </button>
      </div>
      {alertText !== null && !removeOpen ? (
        <p role="alert" className={styles.timeAlert}>
          {alertText}
        </p>
      ) : null}
      <form aria-label="Log time by hand" noValidate className={styles.timeForm} onSubmit={submitAdd}>
        <label style={labelStyle}>
          Minutes spent
          <input
            ref={minutesRef}
            type="text"
            inputMode="numeric"
            style={inputStyle}
            value={minutesText}
            onChange={(event) => setMinutesText(event.target.value)}
          />
        </label>
        <label style={labelStyle}>
          Entry date
          <input type="date" style={inputStyle} value={dateText} onChange={(event) => setDateText(event.target.value)} />
        </label>
        <div className={styles.timeButtons}>
          <button type="submit" style={buttonStyle} disabled={busy}>
            Add time
          </button>
        </div>
      </form>
      {entries.length === 0 ? (
        <p className={styles.timeText}>{TIME_MESSAGES.empty}</p>
      ) : (
        <ul aria-label="Time entries newest first" className={styles.timeList}>
          {entries.map(renderEntry)}
        </ul>
      )}
    </div>
  );
}
