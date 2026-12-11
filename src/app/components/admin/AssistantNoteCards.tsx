"use client";

import { useState } from "react";
import { approveNoteAdd, approveNoteEdit, confirmNoteDelete, setUpNoteSearching } from "@/lib/admin/assistantNoteApprove";
import { NOTE_ASSISTANT_MESSAGES as MESSAGES, needsSearchSetUp } from "@/lib/admin/assistantNotes";
import type { NoteReply } from "@/lib/admin/assistantNotes";
import { deleteQuestion } from "@/lib/admin/list";
import type { useLockedAction } from "./useLockedAction";
import styles from "./panel.module.css";

type CardState = "pending" | "saved" | "deleted" | "rejected" | "cancelled" | "stale";

const STATE_TEXT: Record<Exclude<CardState, "pending">, string> = {
  saved: "Saved",
  deleted: "Deleted",
  rejected: "Rejected",
  cancelled: "Cancelled",
  stale: "Out of date",
};

type Reply = Extract<NoteReply, { kind: "note-add" | "note-edit" | "note-delete" }>;

type Props = {
  reply: Reply;
  busy: boolean;
  run: ReturnType<typeof useLockedAction>["run"];
  say(text: string): void;
};

type Inner<K extends Reply["kind"]> = Omit<Props, "reply"> & { reply: Extract<Reply, { kind: K }> };

const WRAP: React.CSSProperties = { whiteSpace: "pre-wrap", overflowWrap: "anywhere" };
const SCROLL: React.CSSProperties = { ...WRAP, maxHeight: "12rem", overflowY: "auto" };

function Field(props: { name: string; children: React.ReactNode }): React.JSX.Element {
  return (
    <div role="group" aria-label={props.name} className={styles.assistantCertField}>
      {props.children}
    </div>
  );
}

function Line(props: { text: string; scroll?: boolean }): React.JSX.Element {
  return (
    <p className={styles.assistantFieldLine} style={props.scroll ? SCROLL : WRAP}>
      {props.text}
    </p>
  );
}

function Settled(props: { state: CardState }): React.JSX.Element | null {
  if (props.state === "pending") return null;
  return <p className={styles.text}>{STATE_TEXT[props.state]}</p>;
}

function Buttons(props: {
  disabled: boolean;
  first: string;
  second: string;
  onFirst(): void;
  onSecond(): void;
}): React.JSX.Element {
  return (
    <div className={styles.assistantActions}>
      <button type="button" className={styles.cardButton} disabled={props.disabled} onClick={props.onFirst}>
        {props.first}
      </button>
      <button type="button" className={styles.cardButton} disabled={props.disabled} onClick={props.onSecond}>
        {props.second}
      </button>
    </div>
  );
}

function AddCard(props: Inner<"note-add">): React.JSX.Element {
  const { reply, busy, run, say } = props;
  const { content, duplicate } = reply.proposal;
  const [state, setState] = useState<CardState>("pending");
  const settled = state !== "pending";

  const approve = (): Promise<void> =>
    run(async () => {
      const result = await approveNoteAdd(content);
      if (!result.ok) {
        say(MESSAGES.notSaved);
        return;
      }
      setState("saved");
      say(MESSAGES.saved);
      if ((await setUpNoteSearching(result.id)) === "not-yet") say(MESSAGES.notSearchable);
    });

  return (
    <div role="group" aria-label="Proposed note" className={styles.assistantCertCard}>
      <p className={styles.assistantCardTitle}>{`Add the note "${content.title}" under "${content.course}"`}</p>
      <Field name="Title">
        <Line text={content.title} />
      </Field>
      <Field name="Course">
        <Line text={content.course} />
      </Field>
      <Field name="Text">
        <Line text={content.text} scroll />
      </Field>
      {duplicate && <p className={styles.assistantFieldLine}>{MESSAGES.duplicate(content.title, content.course)}</p>}
      <Settled state={state} />
      <Buttons
        disabled={busy || settled}
        first="Approve"
        second="Reject"
        onFirst={() => void approve()}
        onSecond={() => {
          setState("rejected");
          say(MESSAGES.rejected);
        }}
      />
    </div>
  );
}

function Changed(props: { before: string; after: string; scroll?: boolean }): React.JSX.Element {
  if (props.before === props.after) return <Line text={`Unchanged: ${props.before}`} scroll={props.scroll} />;
  return (
    <>
      <Line text={`Before: ${props.before}`} scroll={props.scroll} />
      <Line text={`After: ${props.after}`} scroll={props.scroll} />
    </>
  );
}

function EditCard(props: Inner<"note-edit">): React.JSX.Element {
  const { reply, busy, run, say } = props;
  const { edit } = reply;
  const { before, after } = edit;
  const [state, setState] = useState<CardState>("pending");
  const settled = state !== "pending";

  const approve = (): Promise<void> =>
    run(async () => {
      const result = await approveNoteEdit(edit);
      if (result.ok) {
        setState("saved");
        say(MESSAGES.saved);
        if (needsSearchSetUp(before, after) && (await setUpNoteSearching(edit.entryId)) === "not-yet") {
          say(MESSAGES.notSearchable);
        }
      } else if (result.kind === "changed") {
        setState("stale");
        say(MESSAGES.changed);
      } else if (result.kind === "gone") {
        setState("stale");
        say(MESSAGES.gone);
      } else {
        say(MESSAGES.notSaved);
      }
    });

  return (
    <div role="group" aria-label="Proposed note change" className={styles.assistantCertCard}>
      <p className={styles.assistantCardTitle}>{`Change to the note "${before.title}" under "${before.course}"`}</p>
      <Field name="Title">
        <Changed before={before.title} after={after.title} />
      </Field>
      <Field name="Course">
        <Changed before={before.course} after={after.course} />
      </Field>
      <Field name="Text">
        {before.text === after.text ? (
          <Line text={`Unchanged: ${before.text}`} scroll />
        ) : (
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(14rem, 1fr))", gap: "0.5rem" }}>
            <Line text={`Before: ${before.text}`} scroll />
            <Line text={`After: ${after.text}`} scroll />
          </div>
        )}
      </Field>
      <Settled state={state} />
      <Buttons
        disabled={busy || settled}
        first="Approve"
        second="Reject"
        onFirst={() => void approve()}
        onSecond={() => {
          setState("rejected");
          say(MESSAGES.rejected);
        }}
      />
    </div>
  );
}

function DeleteCard(props: Inner<"note-delete">): React.JSX.Element {
  const { reply, busy, run, say } = props;
  const { deletion } = reply;
  const { before } = deletion;
  const [state, setState] = useState<CardState>("pending");
  const settled = state !== "pending";

  const confirm = (): Promise<void> =>
    run(async () => {
      const result = await confirmNoteDelete(deletion);
      if (result.ok) {
        setState("deleted");
        say(MESSAGES.deleted);
      } else if (result.kind === "changed") {
        setState("stale");
        say(MESSAGES.changedDelete);
      } else if (result.kind === "gone") {
        setState("stale");
        say(MESSAGES.goneDelete);
      } else {
        say(MESSAGES.notDeleted);
      }
    });

  return (
    <div role="group" aria-label="Proposed note deletion" className={styles.assistantCertCard}>
      <p className={styles.assistantCardTitle}>{`Delete the note "${before.title}" under "${before.course}"`}</p>
      <Field name="Title">
        <Line text={before.title} />
      </Field>
      <Field name="Course">
        <Line text={before.course} />
      </Field>
      <p className={styles.assistantFieldLine}>{deleteQuestion(before.title)}</p>
      <Settled state={state} />
      <Buttons
        disabled={busy || settled}
        first="Delete"
        second="Cancel"
        onFirst={() => void confirm()}
        onSecond={() => {
          setState("cancelled");
          say(MESSAGES.cancelled);
        }}
      />
    </div>
  );
}

export function NoteCard(props: Props): React.JSX.Element {
  const { reply, ...rest } = props;
  if (reply.kind === "note-add") return <AddCard {...rest} reply={reply} />;
  if (reply.kind === "note-edit") return <EditCard {...rest} reply={reply} />;
  return <DeleteCard {...rest} reply={reply} />;
}
