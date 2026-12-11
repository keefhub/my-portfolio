"use client";

import { useState } from "react";
import { approvePostAdd, approvePostEdit, confirmPostDelete } from "@/lib/admin/assistantPostApprove";
import { POST_ASSISTANT_MESSAGES } from "@/lib/admin/assistantPosts";
import type { PostProblems, PostReply } from "@/lib/admin/assistantPosts";
import { blogPostLabel } from "@/lib/admin/blogposts";
import type { BlogPostContent } from "@/lib/admin/blogposts";
import { NONE_TEXT } from "@/lib/admin/list";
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

type Reply = Extract<PostReply, { kind: "post-add" | "post-edit" | "post-delete" }>;

type Props = {
  reply: Reply;
  busy: boolean;
  run: ReturnType<typeof useLockedAction>["run"];
  say(text: string): void;
};

type Row = { key: keyof PostProblems | null; label: string; value: string; pre?: boolean };

function orNone(text: string): string {
  return text.trim() === "" ? NONE_TEXT : text;
}

function addRows(content: BlogPostContent): Row[] {
  return [
    { key: "title", label: "Title", value: orNone(content.title) },
    { key: "slug", label: "Address", value: orNone(content.slug) },
    { key: "excerpt", label: "Excerpt", value: orNone(content.excerpt) },
    { key: null, label: "Tags", value: orNone(content.tags) },
    { key: "date", label: "Date", value: orNone(content.date) },
    { key: null, label: "Cover image", value: orNone(content.coverImage) },
    { key: null, label: "Alt text", value: orNone(content.coverAlt) },
    { key: null, label: "Featured", value: content.featured ? "Yes" : "No" },
    { key: "body", label: "Body", value: orNone(content.body), pre: true },
    { key: null, label: "Status", value: content.status },
  ];
}

function changeRows(content: BlogPostContent): Row[] {
  return [
    { key: "title", label: "Title", value: orNone(content.title) },
    { key: "slug", label: "Address", value: orNone(content.slug) },
    { key: "excerpt", label: "Excerpt", value: orNone(content.excerpt) },
    { key: null, label: "Tags", value: orNone(content.tags) },
    { key: "date", label: "Date", value: orNone(content.date) },
    { key: null, label: "Status", value: content.status },
  ];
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

function Problem(props: { problems: PostProblems; field: keyof PostProblems | null }): React.JSX.Element | null {
  const message = props.field === null ? undefined : props.problems[props.field];
  if (message === undefined) return null;
  return <p className={styles.assistantFieldLine}>{`Problem: ${message}`}</p>;
}

function AddCard(props: Omit<Props, "reply"> & { reply: Extract<Reply, { kind: "post-add" }> }): React.JSX.Element {
  const { reply, busy, run, say } = props;
  const { content, problems } = reply.proposal;
  const [state, setState] = useState<CardState>("pending");
  const settled = state !== "pending";

  const approve = (): Promise<void> =>
    run(async () => {
      const result = await approvePostAdd(content);
      if (result.ok) {
        setState("saved");
        say(POST_ASSISTANT_MESSAGES.added);
      } else if (result.kind === "taken") {
        say(POST_ASSISTANT_MESSAGES.taken(content.slug));
      } else {
        say(POST_ASSISTANT_MESSAGES.notSaved);
      }
    });

  return (
    <div role="group" aria-label="Proposed post" className={styles.assistantCertCard}>
      <p className={styles.assistantCardTitle}>{content.title.trim() === "" ? "Add a post" : `Add the post "${content.title}"`}</p>
      {addRows(content).map((row) => (
        <div key={row.label} role="group" aria-label={row.label} className={styles.assistantCertField}>
          <p className={styles.assistantFieldLine} style={row.pre ? { whiteSpace: "pre-wrap" } : undefined}>
            {row.value}
          </p>
          <Problem problems={problems} field={row.key} />
        </div>
      ))}
      {settled && <p className={styles.text}>{STATE_TEXT[state as keyof typeof STATE_TEXT]}</p>}
      <Buttons
        disabled={busy || settled}
        approveOff={Object.keys(problems).length > 0}
        onApprove={() => void approve()}
        onReject={() => {
          setState("rejected");
          say(POST_ASSISTANT_MESSAGES.rejected);
        }}
      />
    </div>
  );
}

function EditCard(props: Omit<Props, "reply"> & { reply: Extract<Reply, { kind: "post-edit" }> }): React.JSX.Element {
  const { reply, busy, run, say } = props;
  const { edit } = reply;
  const [state, setState] = useState<CardState>("pending");
  const settled = state !== "pending";
  const before = changeRows(edit.before);
  const after = changeRows(edit.after);

  const approve = (): Promise<void> =>
    run(async () => {
      const result = await approvePostEdit(edit);
      if (result.ok) {
        setState("saved");
        say(POST_ASSISTANT_MESSAGES.saved);
      } else if (result.kind === "changed") {
        setState("stale");
        say(POST_ASSISTANT_MESSAGES.changed);
      } else if (result.kind === "gone") {
        setState("stale");
        say(POST_ASSISTANT_MESSAGES.gone);
      } else {
        say(POST_ASSISTANT_MESSAGES.notSaved);
      }
    });

  return (
    <div role="group" aria-label="Proposed post change" className={styles.assistantCertCard}>
      <p className={styles.assistantCardTitle}>{`Change to the post "${edit.before.title}"`}</p>
      {before.map((row, index) => {
        const next = after[index];
        return (
          <div key={row.label} role="group" aria-label={row.label} className={styles.assistantCertField}>
            {row.value !== next.value ? (
              <>
                <p className={styles.assistantFieldLine}>{`Before: ${row.value}`}</p>
                <p className={styles.assistantFieldLine}>{`After: ${next.value}`}</p>
              </>
            ) : (
              <p className={styles.assistantFieldLine}>{`Unchanged: ${row.value}`}</p>
            )}
            <Problem problems={edit.problems} field={row.key} />
          </div>
        );
      })}
      {settled && <p className={styles.text}>{STATE_TEXT[state as keyof typeof STATE_TEXT]}</p>}
      <Buttons
        disabled={busy || settled}
        approveOff={Object.keys(edit.problems).length > 0}
        onApprove={() => void approve()}
        onReject={() => {
          setState("rejected");
          say(POST_ASSISTANT_MESSAGES.rejected);
        }}
      />
    </div>
  );
}

function DeleteCard(props: Omit<Props, "reply"> & { reply: Extract<Reply, { kind: "post-delete" }> }): React.JSX.Element {
  const { reply, busy, run, say } = props;
  const { deletion } = reply;
  const [state, setState] = useState<CardState>("pending");
  const settled = state !== "pending";
  const label = blogPostLabel(deletion.before).trim() === "" ? deletion.before.slug : blogPostLabel(deletion.before);

  const confirm = (): Promise<void> =>
    run(async () => {
      const result = await confirmPostDelete(deletion);
      if (result.ok) {
        setState("deleted");
        say(POST_ASSISTANT_MESSAGES.deleted);
      } else if (result.kind === "changed") {
        setState("stale");
        say(POST_ASSISTANT_MESSAGES.changedDelete);
      } else if (result.kind === "gone") {
        setState("stale");
        say(POST_ASSISTANT_MESSAGES.goneDelete);
      } else {
        say(POST_ASSISTANT_MESSAGES.notDeleted);
      }
    });

  return (
    <div role="group" aria-label="Proposed post deletion" className={styles.assistantCertCard}>
      <p className={styles.assistantCardTitle}>{`Delete the post "${label}"`}</p>
      <dl className={styles.assistantRows}>
        <div className={styles.assistantRow}>
          <dt>Address</dt>
          <dd>{orNone(deletion.before.slug)}</dd>
        </div>
        <div className={styles.assistantRow}>
          <dt>Status</dt>
          <dd>{deletion.before.status}</dd>
        </div>
      </dl>
      <p className={styles.assistantFieldLine}>{POST_ASSISTANT_MESSAGES.confirm(label)}</p>
      {settled && <p className={styles.text}>{STATE_TEXT[state as keyof typeof STATE_TEXT]}</p>}
      <div className={styles.assistantActions}>
        <button type="button" className={styles.cardButton} disabled={busy || settled} onClick={() => void confirm()}>
          Delete
        </button>
        <button
          type="button"
          className={styles.cardButton}
          disabled={busy || settled}
          onClick={() => {
            setState("cancelled");
            say(POST_ASSISTANT_MESSAGES.cancelled);
          }}
        >
          Cancel
        </button>
      </div>
    </div>
  );
}

export function PostCard(props: Props): React.JSX.Element {
  const { reply, ...rest } = props;
  if (reply.kind === "post-add") return <AddCard {...rest} reply={reply} />;
  if (reply.kind === "post-edit") return <EditCard {...rest} reply={reply} />;
  return <DeleteCard {...rest} reply={reply} />;
}
