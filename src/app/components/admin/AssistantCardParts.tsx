"use client";

import { useState } from "react";
import type { DeleteResult, EditResult } from "@/lib/admin/assistantApproveCore";
import type { LockedAction } from "./useLockedAction";
import styles from "./panel.module.css";

// The parts every approval card in the assistant chat is built from, and the one hook that owns a card's state.

export const CARD_STATE_TEXT = {
  saved: "Saved",
  added: "Added",
  partial: "Partly saved",
  incomplete: "Saved without all its parts",
  deleted: "Deleted",
  rejected: "Rejected",
  cancelled: "Cancelled",
  stale: "Out of date",
} as const;

export type CardState = "pending" | "confirming" | keyof typeof CARD_STATE_TEXT;

// What the chat hands every card: the shared busy flag, the locked runner and the line that adds a chat message.
export type CardContext = { busy: boolean; run: LockedAction["run"]; say(text: string): void };

// What an approval changes: the card's new state (none leaves it pending) and a chat line (none says nothing).
export type Outcome = { state?: CardState; say?: string };

type Apply = (outcome: Outcome) => void;

export function useApprovalCard(context: CardContext): {
  state: CardState;
  disabled: boolean;
  approve(action: (apply: Apply) => Promise<Outcome | void>): Promise<void>;
  settle(state: CardState, line?: string): void;
} {
  const { busy, run, say } = context;
  const [state, setState] = useState<CardState>("pending");

  const apply: Apply = (outcome) => {
    if (outcome.state !== undefined) setState(outcome.state);
    if (outcome.say !== undefined) say(outcome.say);
  };

  return {
    state,
    disabled: busy || state !== "pending",
    approve: (action) =>
      run(async () => {
        const outcome = await action(apply);
        if (outcome) apply(outcome);
      }),
    settle: (next, line) => apply({ state: next, say: line }),
  };
}

// The outcome of a save or a delete that can come back changed or gone.
export function changeOutcome(
  result: EditResult | DeleteResult,
  done: "saved" | "deleted",
  lines: { done: string; changed: string; gone: string; failed: string },
): Outcome {
  if (result.ok) return { state: done, say: lines.done };
  if (result.kind === "changed") return { state: "stale", say: lines.changed };
  if (result.kind === "gone") return { state: "stale", say: lines.gone };
  return { say: lines.failed };
}

export function Card(props: { label: string; title: string; task?: boolean; children: React.ReactNode }): React.JSX.Element {
  const className = props.task ? `${styles.assistantCard} ${styles.assistantTaskCard}` : styles.assistantCard;
  return (
    <div role="group" aria-label={props.label} className={className}>
      <p className={styles.assistantCardTitle}>{props.title}</p>
      {props.children}
    </div>
  );
}

const WRAP: React.CSSProperties = { whiteSpace: "pre-wrap", overflowWrap: "anywhere" };

const LINE_STYLES = {
  plain: undefined,
  pre: { whiteSpace: "pre-wrap" } as React.CSSProperties,
  wrap: WRAP,
  scroll: { ...WRAP, maxHeight: "12rem", overflowY: "auto" } as React.CSSProperties,
};

export type LineStyle = keyof typeof LINE_STYLES;

export function Field(props: { name: string; children: React.ReactNode }): React.JSX.Element {
  return (
    <div role="group" aria-label={props.name} className={styles.assistantCardField}>
      {props.children}
    </div>
  );
}

export function Line(props: { text: string; style?: LineStyle }): React.JSX.Element {
  return (
    <p className={styles.assistantFieldLine} style={LINE_STYLES[props.style ?? "plain"]}>
      {props.text}
    </p>
  );
}

export function Problem(props: { message: string | undefined }): React.JSX.Element | null {
  return props.message === undefined ? null : <Line text={`Problem: ${props.message}`} />;
}

// "Unchanged: x", or "Before: x" and "After: y" (and the problem with the new value).
export function Changed(props: {
  before: string;
  after: string;
  changed?: boolean;
  style?: LineStyle;
  problem?: string;
}): React.JSX.Element {
  const { before, after, style } = props;
  if (!(props.changed ?? before !== after)) return <Line text={`Unchanged: ${before}`} style={style} />;
  return (
    <>
      <Line text={`Before: ${before}`} style={style} />
      <Line text={`After: ${after}`} style={style} />
      <Problem message={props.problem} />
    </>
  );
}

export function Rows(props: { rows: ReadonlyArray<{ label: string; value: React.ReactNode }> }): React.JSX.Element {
  return (
    <dl className={styles.assistantRows}>
      {props.rows.map((row) => (
        <div key={row.label} className={styles.assistantRow}>
          <dt>{row.label}</dt>
          <dd>{row.value}</dd>
        </div>
      ))}
    </dl>
  );
}

export function Settled(props: { state: CardState }): React.JSX.Element | null {
  if (!(props.state in CARD_STATE_TEXT)) return null;
  return <p className={styles.text}>{CARD_STATE_TEXT[props.state as keyof typeof CARD_STATE_TEXT]}</p>;
}

export function Buttons(props: {
  disabled: boolean;
  approveOff?: boolean;
  first?: string;
  second?: string;
  onFirst(): void;
  onSecond(): void;
}): React.JSX.Element {
  return (
    <div className={styles.assistantActions}>
      <button type="button" className={styles.cardButton} disabled={props.disabled || props.approveOff === true} onClick={props.onFirst}>
        {props.first ?? "Approve"}
      </button>
      <button type="button" className={styles.cardButton} disabled={props.disabled} onClick={props.onSecond}>
        {props.second ?? "Reject"}
      </button>
    </div>
  );
}

export function ConfirmDelete(props: { question: string; busy: boolean; onConfirm(): void; onCancel(): void }): React.JSX.Element {
  return (
    <div role="group" aria-label="Confirm deletion" className={styles.assistantCardConfirm}>
      <Line text={props.question} />
      <Buttons disabled={props.busy} first="Confirm delete" second="Cancel" onFirst={props.onConfirm} onSecond={props.onCancel} />
    </div>
  );
}
