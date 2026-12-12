"use client";

import { useState } from "react";
import { approveSubscriptionAdd, approveSubscriptionEdit, confirmSubscriptionDelete } from "@/lib/admin/assistantSubscriptionApprove";
import { SUBSCRIPTION_ASSISTANT_MESSAGES as MESSAGES, subscriptionRows } from "@/lib/admin/assistantSubscriptions";
import type { SubscriptionProblems, SubscriptionReply } from "@/lib/admin/assistantSubscriptions";
import { subscriptionDeleteQuestion } from "@/lib/admin/subscriptions";
import styles from "./panel.module.css";

type CardState = "pending" | "confirming" | "saved" | "deleted" | "rejected" | "cancelled" | "stale";

const STATE_TEXT: Record<Exclude<CardState, "pending" | "confirming">, string> = {
  saved: "Saved",
  deleted: "Deleted",
  rejected: "Rejected",
  cancelled: "Cancelled",
  stale: "Out of date",
};

type Reply = Extract<SubscriptionReply, { kind: "sub-add" | "sub-edit" | "sub-delete" }>;
type Props = {
  reply: Reply;
  busy: boolean;
  run(action: () => Promise<void>): Promise<void>;
  say(text: string): void;
};

function Buttons(props: { disabled: boolean; approveOff?: boolean; onApprove(): void; onReject(): void }): React.JSX.Element {
  return (
    <div className={styles.assistantActions}>
      <button type="button" className={styles.cardButton} disabled={props.disabled || props.approveOff === true} onClick={props.onApprove}>
        Approve
      </button>
      <button type="button" className={styles.cardButton} disabled={props.disabled} onClick={props.onReject}>
        Reject
      </button>
    </div>
  );
}

function Settled(props: { state: CardState }): React.JSX.Element | null {
  if (props.state === "pending" || props.state === "confirming") return null;
  return <p className={styles.text}>{STATE_TEXT[props.state]}</p>;
}

function AddCard(props: Omit<Props, "reply"> & { reply: Extract<Reply, { kind: "sub-add" }> }): React.JSX.Element {
  const { reply, busy, run, say } = props;
  const { content, problems, duplicate } = reply.proposal;
  const [state, setState] = useState<CardState>("pending");
  const name = content.name.trim();

  const approve = (): Promise<void> =>
    run(async () => {
      const result = await approveSubscriptionAdd(content);
      if (result.ok) {
        setState("saved");
        say(MESSAGES.added);
      } else {
        say(MESSAGES.notSaved);
      }
    });

  return (
    <div role="group" aria-label="Proposed subscription" className={styles.assistantCertCard}>
      <p className={styles.assistantCardTitle}>{name === "" ? "Add a subscription" : `Add the subscription "${name}"`}</p>
      {subscriptionRows(content).map((row) => (
        <div key={row.key} role="group" aria-label={row.label} className={styles.assistantCertField}>
          <p className={styles.assistantFieldLine}>{row.value}</p>
          {problems[row.key] !== undefined && <p className={styles.assistantFieldLine}>{`Problem: ${problems[row.key]}`}</p>}
        </div>
      ))}
      {duplicate && <p className={styles.assistantFieldLine}>{MESSAGES.duplicate(name)}</p>}
      <Settled state={state} />
      <Buttons
        disabled={busy || state !== "pending"}
        approveOff={Object.keys(problems).length > 0}
        onApprove={() => void approve()}
        onReject={() => {
          setState("rejected");
          say(MESSAGES.rejected);
        }}
      />
    </div>
  );
}

function EditCard(props: Omit<Props, "reply"> & { reply: Extract<Reply, { kind: "sub-edit" }> }): React.JSX.Element {
  const { reply, busy, run, say } = props;
  const { edit } = reply;
  const [state, setState] = useState<CardState>("pending");
  const before = subscriptionRows(edit.before);
  const after = subscriptionRows(edit.after);
  const problems: SubscriptionProblems = edit.problems;

  const approve = (): Promise<void> =>
    run(async () => {
      const result = await approveSubscriptionEdit(edit);
      if (result.ok) {
        setState("saved");
        say(MESSAGES.saved);
      } else if (result.kind === "changed") {
        setState("stale");
        say(MESSAGES.changed);
      } else if (result.kind === "gone") {
        setState("stale");
        say(MESSAGES.gone(edit.before.name));
      } else {
        say(MESSAGES.notSaved);
      }
    });

  return (
    <div role="group" aria-label="Proposed subscription change" className={styles.assistantCertCard}>
      <p className={styles.assistantCardTitle}>{`Change to the subscription "${edit.before.name}"`}</p>
      {before.map((row, index) => {
        const next = after[index];
        const changed = row.value !== next.value || problems[row.key] !== undefined;
        return (
          <div key={row.key} role="group" aria-label={row.label} className={styles.assistantCertField}>
            {changed ? (
              <>
                <p className={styles.assistantFieldLine}>{`Before: ${row.value}`}</p>
                <p className={styles.assistantFieldLine}>{`After: ${next.value}`}</p>
                {problems[row.key] !== undefined && <p className={styles.assistantFieldLine}>{`Problem: ${problems[row.key]}`}</p>}
              </>
            ) : (
              <p className={styles.assistantFieldLine}>{`Unchanged: ${row.value}`}</p>
            )}
          </div>
        );
      })}
      <Settled state={state} />
      <Buttons
        disabled={busy || state !== "pending"}
        approveOff={Object.keys(problems).length > 0}
        onApprove={() => void approve()}
        onReject={() => {
          setState("rejected");
          say(MESSAGES.rejected);
        }}
      />
    </div>
  );
}

function DeleteCard(props: Omit<Props, "reply"> & { reply: Extract<Reply, { kind: "sub-delete" }> }): React.JSX.Element {
  const { reply, busy, run, say } = props;
  const { deletion } = reply;
  const name = deletion.before.name;
  const [state, setState] = useState<CardState>("pending");
  const rows = subscriptionRows(deletion.before).filter((row) => row.key !== "month" || deletion.before.month !== null);

  const confirm = (): Promise<void> =>
    run(async () => {
      const result = await confirmSubscriptionDelete(deletion);
      if (result.ok) {
        setState("deleted");
        say(MESSAGES.deleted);
      } else if (result.kind === "changed") {
        setState("stale");
        say(MESSAGES.changedDelete);
      } else if (result.kind === "gone") {
        setState("stale");
        say(MESSAGES.goneDelete(name));
      } else {
        say(MESSAGES.notDeleted);
      }
    });

  return (
    <div role="group" aria-label="Proposed subscription deletion" className={styles.assistantCertCard}>
      <p className={styles.assistantCardTitle}>{`Delete the subscription "${name}"`}</p>
      <dl className={styles.assistantRows}>
        {rows.map((row) => (
          <div key={row.key} className={styles.assistantRow}>
            <dt>{row.label}</dt>
            <dd>{row.value}</dd>
          </div>
        ))}
      </dl>
      {state === "confirming" && (
        <div role="group" aria-label="Confirm deletion" className={styles.assistantCertConfirm}>
          <p className={styles.assistantFieldLine}>{subscriptionDeleteQuestion(name)}</p>
          <div className={styles.assistantActions}>
            <button type="button" className={styles.cardButton} disabled={busy} onClick={() => void confirm()}>
              Confirm delete
            </button>
            <button
              type="button"
              className={styles.cardButton}
              disabled={busy}
              onClick={() => {
                setState("cancelled");
                say(MESSAGES.cancelled);
              }}
            >
              Cancel
            </button>
          </div>
        </div>
      )}
      <Settled state={state} />
      <Buttons
        disabled={busy || state !== "pending"}
        onApprove={() => setState("confirming")}
        onReject={() => {
          setState("rejected");
          say(MESSAGES.rejectedDelete);
        }}
      />
    </div>
  );
}

export function SubscriptionCard(props: Props): React.JSX.Element {
  const { reply, ...rest } = props;
  if (reply.kind === "sub-add") return <AddCard {...rest} reply={reply} />;
  if (reply.kind === "sub-edit") return <EditCard {...rest} reply={reply} />;
  return <DeleteCard {...rest} reply={reply} />;
}
