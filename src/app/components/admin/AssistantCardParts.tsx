"use client";

import { useEffect, useState } from "react";
import type { DeleteResult, EditResult } from "@/lib/admin/assistantApproveCore";
import { workedText } from "@/lib/admin/assistantWorkedOut";
import type { ReplyMarks } from "@/lib/admin/assistantWorkedOut";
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
  replaced: "Replaced",
} as const;

export type CardState = "pending" | "confirming" | keyof typeof CARD_STATE_TEXT;

// What the chat hands every card: the shared busy flag, the locked runner and the line that adds a chat message.
export type CardContext = { busy: boolean; run: LockedAction["run"]; say(text: string): void };

// What an approval changes: the card's new state (none leaves it pending) and a chat line (none says nothing).
export type Outcome = { state?: CardState; say?: string };

type Apply = (outcome: Outcome) => void;

// approve takes an action that either returns the Outcome (the usual way) or, only where an intermediate state must land
// before a later await (the note add: "Saved" shows before its search set-up runs), calls apply itself.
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
  lines: { done: string; changed: string; gone: string; failed: string; partial?: string; tagRequired?: string },
): Outcome {
  if (result.ok) return { state: done, say: lines.done };
  if (result.kind === "tag-required" && lines.tagRequired !== undefined) return { say: lines.tagRequired };
  if (result.kind === "partial" && lines.partial !== undefined) return { state: "incomplete", say: lines.partial };
  if (result.kind === "changed") return { state: "stale", say: lines.changed };
  if (result.kind === "gone") return { state: "stale", say: lines.gone };
  return { say: lines.failed };
}

export function Card(props: {
  label: string;
  title: string;
  task?: boolean;
  replaced?: boolean;
  children: React.ReactNode;
}): React.JSX.Element {
  const className = [styles.assistantCard, props.task && styles.assistantTaskCard, props.replaced && styles.assistantCardReplaced]
    .filter(Boolean)
    .join(" ");
  return (
    <div role="group" aria-label={props.label} className={className}>
      <p className={styles.assistantCardTitle}>{props.title}</p>
      {props.children}
    </div>
  );
}

const LINE_CLASSES = {
  plain: undefined,
  pre: styles.assistantLinePre,
  wrap: styles.assistantLineWrap,
  scroll: styles.assistantLineScroll,
};

export type LineStyle = keyof typeof LINE_CLASSES;

export function Field(props: { name: string; children: React.ReactNode }): React.JSX.Element {
  return (
    <div role="group" aria-label={props.name} className={styles.assistantCardField}>
      {props.children}
    </div>
  );
}

// The mark after a value the owner did not type.
function SuggestedMark(props: { on: boolean | undefined }): React.JSX.Element | null {
  return props.on === true ? <span className={styles.assistantSuggested}>Suggested</span> : null;
}

// The mark texts of one card row, in list order.
export function markOf(marks: ReplyMarks | undefined, key: string): string[] {
  return (marks?.worked ?? []).filter((mark) => mark.key === key).map(workedText);
}

// The marks after a value worked out from the owner's words.
function WorkedMarks(props: { texts: readonly string[] | undefined }): React.ReactNode {
  return props.texts?.map((text, index) => (
    <span key={index} className={styles.assistantWorked}>
      {text}
    </span>
  ));
}

export function Line(props: { text: string; style?: LineStyle; suggested?: boolean; worked?: readonly string[] }): React.JSX.Element {
  return (
    <p className={[styles.assistantFieldLine, LINE_CLASSES[props.style ?? "plain"]].filter(Boolean).join(" ")}>
      {props.text}
      <SuggestedMark on={props.suggested} />
      <WorkedMarks texts={props.worked} />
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
  suggested?: boolean;
  worked?: readonly string[];
}): React.JSX.Element {
  const { before, after, style, suggested, worked } = props;
  if (!(props.changed ?? before !== after)) {
    return <Line text={`Unchanged: ${before}`} style={style} suggested={suggested} worked={worked} />;
  }
  return (
    <>
      <Line text={`Before: ${before}`} style={style} />
      <Line text={`After: ${after}`} style={style} suggested={suggested} worked={worked} />
      <Problem message={props.problem} />
    </>
  );
}

type Row = { label: string; value: React.ReactNode; suggested?: boolean; worked?: readonly string[] };

export function Rows(props: { rows: ReadonlyArray<Row> }): React.JSX.Element {
  return (
    <dl className={styles.assistantRows}>
      {props.rows.map((row) => (
        <div key={row.label} className={styles.assistantRow}>
          <dt>{row.label}</dt>
          <dd>
            {row.value}
            <SuggestedMark on={row.suggested} />
            <WorkedMarks texts={row.worked} />
          </dd>
        </div>
      ))}
    </dl>
  );
}

function isSettledState(state: CardState): state is keyof typeof CARD_STATE_TEXT {
  return state in CARD_STATE_TEXT;
}

export function Settled(props: { state: CardState }): React.JSX.Element | null {
  if (!isSettledState(props.state)) return null;
  return <p className={styles.text}>{CARD_STATE_TEXT[props.state]}</p>;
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

// What differs between the approval cards of every kind; ChangeCard has no branch on the kind of reply.
export type ChangeCardSpec = {
  label: string;
  title: string;
  // The chat line shown beside the card, or none.
  note?: string | null;
  // The task proposal's card: it only switches the card's background.
  task?: boolean;
  // The rows or fields between the title and the settled line.
  body: React.ReactNode;
  // Approve is off while the proposal has problems.
  approveOff?: boolean;
  // The two button labels where they are not Approve and Reject.
  labels?: { first: string; second: string };
  // What the second button settles, and the chat line it adds (none says nothing).
  declined: { state: "rejected" | "cancelled"; say?: string };
  // A delete that asks first: the first button opens the question, Cancel there settles with cancelSay.
  confirm?: { question: string; cancelSay: string };
  approve(apply: (outcome: Outcome) => void): Promise<Outcome | void>;
};

export function ChangeCard(
  props: CardContext & { spec: ChangeCardSpec; replaced?: boolean; onState?: (state: CardState) => void },
): React.JSX.Element {
  const { spec, replaced = false, onState, ...context } = props;
  const { confirm, declined, labels } = spec;
  const card = useApprovalCard(context);
  const run = (): void => void card.approve(spec.approve);
  const state: CardState = replaced ? "replaced" : card.state;

  useEffect(() => {
    onState?.(state);
  }, [state, onState]);

  return (
    <Card label={spec.label} title={spec.title} task={spec.task} replaced={replaced}>
      {spec.body}
      {!replaced && confirm !== undefined && card.state === "confirming" && (
        <ConfirmDelete
          question={confirm.question}
          busy={context.busy}
          onConfirm={run}
          onCancel={() => card.settle("cancelled", confirm.cancelSay)}
        />
      )}
      <Settled state={state} />
      {!replaced && (
        <Buttons
          disabled={card.disabled}
          approveOff={spec.approveOff}
          first={labels?.first}
          second={labels?.second}
          onFirst={confirm === undefined ? run : () => card.settle("confirming")}
          onSecond={() => card.settle(declined.state, declined.say)}
        />
      )}
    </Card>
  );
}
