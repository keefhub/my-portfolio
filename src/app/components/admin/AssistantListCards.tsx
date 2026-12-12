"use client";

import { useState } from "react";
import { approveListAdd, approveListEdit, confirmListDelete } from "@/lib/admin/assistantListApprove";
import { deletionRowsOf, labelOf, nameOf, nounOf, rowsOf } from "@/lib/admin/assistantListSections";
import type { ListProblems, ListSection, SectionContent } from "@/lib/admin/assistantListSections";
import { LIST_MESSAGES } from "@/lib/admin/assistantLists";
import type { ListAddReply, ListDeleteReply, ListEditReply } from "@/lib/admin/assistantLists";
import styles from "./panel.module.css";

type CardState = "pending" | "confirming" | "added" | "saved" | "deleted" | "rejected" | "cancelled" | "stale";

const STATE_TEXT: Record<Exclude<CardState, "pending" | "confirming">, string> = {
  added: "Saved",
  saved: "Saved",
  deleted: "Deleted",
  rejected: "Rejected",
  cancelled: "Cancelled",
  stale: "Out of date",
};

type Props = {
  reply: ListAddReply | ListEditReply | ListDeleteReply;
  busy: boolean;
  run(action: () => Promise<void>): Promise<void>;
  say(text: string): void;
};

function addTitle(section: ListSection, content: SectionContent): string {
  const noun = nounOf(section);
  if (nameOf(section, content).trim() === "") return `Add ${section === "experience" ? "an" : "a"} ${noun}`;
  return `Add the ${noun} "${labelOf(section, content)}"`;
}

function Duplicates(props: { lines: readonly string[] }): React.JSX.Element {
  return (
    <>
      {props.lines.map((line, index) => (
        <p key={index} className={styles.assistantFieldLine}>
          {line}
        </p>
      ))}
    </>
  );
}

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

function AddCard(props: Omit<Props, "reply"> & { reply: ListAddReply }): React.JSX.Element {
  const { reply, busy, run, say } = props;
  const { section } = reply;
  const { content, problems, duplicates } = reply.proposal;
  const messages = LIST_MESSAGES(section);
  const [state, setState] = useState<CardState>("pending");
  const settled = state !== "pending";

  const approve = (): Promise<void> =>
    run(async () => {
      const result = await approveListAdd(section, content);
      if (result.ok) {
        setState("added");
        say(messages.added);
      } else {
        say(messages.notSaved);
      }
    });

  return (
    <div role="group" aria-label={`Proposed ${nounOf(section)}`} className={styles.assistantCertCard}>
      <p className={styles.assistantCardTitle}>{addTitle(section, content)}</p>
      {rowsOf(section, content).map((row) => (
        <div key={row.key} role="group" aria-label={row.label} className={styles.assistantCertField}>
          <p className={styles.assistantFieldLine}>{row.value}</p>
          {problems[row.key] !== undefined && <p className={styles.assistantFieldLine}>{`Problem: ${problems[row.key]}`}</p>}
        </div>
      ))}
      <Duplicates lines={duplicates} />
      {settled && <p className={styles.text}>{STATE_TEXT[state as keyof typeof STATE_TEXT]}</p>}
      <Buttons
        disabled={busy || settled}
        approveOff={Object.keys(problems).length > 0}
        onApprove={() => void approve()}
        onReject={() => {
          setState("rejected");
          say(messages.rejected);
        }}
      />
    </div>
  );
}

function EditCard(props: Omit<Props, "reply"> & { reply: ListEditReply }): React.JSX.Element {
  const { reply, busy, run, say } = props;
  const { section } = reply;
  const { edit } = reply;
  const messages = LIST_MESSAGES(section);
  const [state, setState] = useState<CardState>("pending");
  const settled = state !== "pending";
  const before = rowsOf(section, edit.before);
  const after = rowsOf(section, edit.after);
  const problems: ListProblems = edit.problems;

  const approve = (): Promise<void> =>
    run(async () => {
      const result = await approveListEdit(section, edit);
      if (result.ok) {
        setState("saved");
        say(messages.saved);
      } else if (result.kind === "changed") {
        setState("stale");
        say(messages.changed);
      } else if (result.kind === "gone") {
        setState("stale");
        say(messages.gone);
      } else {
        say(messages.notSaved);
      }
    });

  return (
    <div role="group" aria-label={`Proposed ${nounOf(section)} change`} className={styles.assistantCertCard}>
      <p className={styles.assistantCardTitle}>{`Change to the ${nounOf(section)} "${labelOf(section, edit.before)}"`}</p>
      {before.map((row, index) => {
        const next = after[index];
        const changed = (row.raw ?? row.value) !== (next.raw ?? next.value);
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
      <Duplicates lines={edit.duplicates} />
      {settled && <p className={styles.text}>{STATE_TEXT[state as keyof typeof STATE_TEXT]}</p>}
      <Buttons
        disabled={busy || settled}
        approveOff={Object.keys(problems).length > 0}
        onApprove={() => void approve()}
        onReject={() => {
          setState("rejected");
          say(messages.rejected);
        }}
      />
    </div>
  );
}

function DeleteCard(props: Omit<Props, "reply"> & { reply: ListDeleteReply }): React.JSX.Element {
  const { reply, busy, run, say } = props;
  const { section, deletion } = reply;
  const messages = LIST_MESSAGES(section);
  const label = labelOf(section, deletion.before);
  const [state, setState] = useState<CardState>("pending");
  const settled = state !== "pending" && state !== "confirming";

  const confirm = (): Promise<void> =>
    run(async () => {
      const result = await confirmListDelete(section, deletion);
      if (result.ok) {
        setState("deleted");
        say(messages.deleted);
      } else if (result.kind === "changed") {
        setState("stale");
        say(messages.changedDelete);
      } else if (result.kind === "gone") {
        setState("stale");
        say(messages.goneDelete);
      } else {
        say(messages.notDeleted);
      }
    });

  return (
    <div role="group" aria-label={`Proposed ${nounOf(section)} deletion`} className={styles.assistantCertCard}>
      <p className={styles.assistantCardTitle}>{`Delete the ${nounOf(section)} "${label}"`}</p>
      <dl className={styles.assistantRows}>
        {deletionRowsOf(section, deletion.before).map((row) => (
          <div key={row.label} className={styles.assistantRow}>
            <dt>{row.label}</dt>
            <dd>{row.value}</dd>
          </div>
        ))}
      </dl>
      {state === "confirming" && (
        <div role="group" aria-label="Confirm deletion" className={styles.assistantCertConfirm}>
          <p className={styles.assistantFieldLine}>{messages.confirm(label)}</p>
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
                say(messages.cancelled);
              }}
            >
              Cancel
            </button>
          </div>
        </div>
      )}
      {settled && <p className={styles.text}>{STATE_TEXT[state as keyof typeof STATE_TEXT]}</p>}
      <Buttons
        disabled={busy || state !== "pending"}
        onApprove={() => setState("confirming")}
        onReject={() => {
          setState("rejected");
          say(messages.rejectedDelete);
        }}
      />
    </div>
  );
}

export function ListCard(props: Props): React.JSX.Element {
  const { reply, ...rest } = props;
  if (reply.kind === "list-add") return <AddCard {...rest} reply={reply} />;
  if (reply.kind === "list-edit") return <EditCard {...rest} reply={reply} />;
  return <DeleteCard {...rest} reply={reply} />;
}

