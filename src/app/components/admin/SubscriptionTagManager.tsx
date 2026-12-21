"use client";

import { useEffect, useRef, useState } from "react";
import { LIST_MESSAGES } from "@/lib/admin/list";
import { checkTagName } from "@/lib/admin/taskTags";
import {
  SUBSCRIPTION_TAG_MESSAGES,
  subscriptionTagDeleteQuestion,
  subscriptionTagProblemMessage,
  type SubscriptionTag,
  type TagOutcome,
} from "@/lib/admin/subscriptionTags";
import { buttonProps, inputStyle, labelStyle, Notice } from "./formParts";
import FormWindow from "./FormWindow";
import { useFormWindow } from "./useFormWindow";
import styles from "./subscriptions.module.css";

export type Part =
  | { kind: "new" }
  | { kind: "rename"; tag: SubscriptionTag }
  | { kind: "delete"; tag: SubscriptionTag }
  | null;
type Message = { kind: "status" | "alert"; text: string };

function TagNameForm(props: {
  formId: string;
  part: { kind: "new" } | { kind: "rename"; tag: SubscriptionTag };
  tags: SubscriptionTag[];
  onSubmit(name: string): Promise<Message | null>;
  onDirtyChange(dirty: boolean): void;
}): React.JSX.Element {
  const { part, tags } = props;
  const initial = part.kind === "rename" ? part.tag.name : "";
  const [text, setText] = useState(initial);
  const [error, setError] = useState<Message | null>(null);
  const boxRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    boxRef.current?.focus();
  }, []);

  async function submit(): Promise<void> {
    const checked = checkTagName(text, tags, part.kind === "rename" ? part.tag.id : undefined);
    if (!checked.ok) {
      setError({ kind: "alert", text: subscriptionTagProblemMessage(checked.problem) });
      return;
    }
    const failure = await props.onSubmit(text.trim());
    if (failure) setError(failure);
  }

  return (
    <form
      id={props.formId}
      aria-label={part.kind === "new" ? "New tag form" : "Rename tag form"}
      noValidate
      className={styles.tagForm}
      onSubmit={(event) => {
        event.preventDefault();
        void submit();
      }}
    >
      <label htmlFor="subscription-tag-name" style={labelStyle}>
        Tag name
      </label>
      <input
        id="subscription-tag-name"
        ref={boxRef}
        type="text"
        style={inputStyle}
        value={text}
        onChange={(e) => {
          setText(e.target.value);
          props.onDirtyChange(e.target.value !== initial);
        }}
      />
      {error && <Notice kind={error.kind} text={error.text} />}
    </form>
  );
}

export default function SubscriptionTagManager(props: {
  load: "loading" | "failed" | "ready";
  tags: SubscriptionTag[];
  busy: boolean;
  onCreate(name: string): Promise<TagOutcome>;
  onRename(id: string, name: string): Promise<TagOutcome>;
  onDelete(id: string): Promise<TagOutcome>;
  part: Part;
  onPartChange(part: Part): void;
}): React.JSX.Element {
  const { load, tags, busy, part, onPartChange } = props;
  const [message, setMessage] = useState<Message | null>(null);
  const inWindow = part !== null && part.kind !== "delete";
  const windowState = useFormWindow("subscription-tag-form", { open: inWindow });

  function open(next: Part): void {
    setMessage(null);
    onPartChange(next);
  }

  function close(): void {
    setMessage(null);
    onPartChange(null);
  }

  // Returns the failure to show inside the window, or null when the window closed or the message moved outside.
  function finish(outcome: TagOutcome, success: string): Message | null {
    if (outcome.ok) {
      setMessage({ kind: "status", text: success });
      onPartChange(null);
      return null;
    }
    const failure: Message = { kind: "alert", text: outcome.message };
    if (outcome.gone) {
      setMessage(failure);
      onPartChange(null);
      return null;
    }
    return failure;
  }

  async function submit(name: string): Promise<Message | null> {
    if (!part || part.kind === "delete") return null;
    if (part.kind === "new") return finish(await props.onCreate(name), SUBSCRIPTION_TAG_MESSAGES.added);
    return finish(await props.onRename(part.tag.id, name), SUBSCRIPTION_TAG_MESSAGES.saved);
  }

  async function confirm(tag: SubscriptionTag): Promise<void> {
    const failure = finish(await props.onDelete(tag.id), SUBSCRIPTION_TAG_MESSAGES.deleted);
    if (failure) setMessage(failure);
  }

  return (
    <div role="group" aria-label="Subscription tags" className={styles.tagArea}>
      <h4 className={styles.tagHeading}>Tags</h4>
      {load === "loading" && <p className={styles.note}>{SUBSCRIPTION_TAG_MESSAGES.loading}</p>}
      {load === "failed" && <Notice kind="alert" text={SUBSCRIPTION_TAG_MESSAGES.loadFailed} />}
      {message && !inWindow && <Notice kind={message.kind} text={message.text} />}
      {part && part.kind !== "delete" && (
        <FormWindow
          title={part.kind === "new" ? "Add tag" : "Rename tag"}
          thing="tag"
          formId={windowState.formId}
          dirty={windowState.dirty}
          busy={busy}
          onClose={close}
        >
          <TagNameForm
            key={part.kind === "new" ? "new" : part.tag.id}
            formId={windowState.formId}
            part={part}
            tags={tags}
            onSubmit={submit}
            onDirtyChange={windowState.onDirtyChange}
          />
        </FormWindow>
      )}
      {part && part.kind === "delete" && (
        <div role="group" aria-label="Confirm tag delete" className={styles.tagConfirm}>
          <p className={styles.note}>{subscriptionTagDeleteQuestion(part.tag.name)}</p>
          <div className={styles.tagActions}>
            <button type="button" {...buttonProps("secondary")} onClick={close}>
              {LIST_MESSAGES.cancel}
            </button>
            <button
              type="button"
              {...buttonProps("secondary")}
              disabled={busy}
              onClick={() => void confirm(part.tag)}
            >
              Confirm delete tag
            </button>
          </div>
        </div>
      )}
      {load === "ready" && tags.length === 0 && <p className={styles.note}>{SUBSCRIPTION_TAG_MESSAGES.noTags}</p>}
      {load === "ready" && tags.length > 0 && (
        <ul aria-label="All subscription tags" className={styles.tagList}>
          {tags.map((tag) => (
            <li key={tag.id} className={styles.tagRow}>
              <span className={styles.tagName}>{tag.name}</span>
              <span className={styles.tagActions}>
                <button
                  type="button"
                  {...buttonProps("secondary")}
                  aria-label={`Rename tag ${tag.name}`}
                  onClick={() => open({ kind: "rename", tag })}
                >
                  Rename
                </button>
                <button
                  type="button"
                  {...buttonProps("secondary")}
                  aria-label={`Delete tag ${tag.name}`}
                  onClick={() => open({ kind: "delete", tag })}
                >
                  Delete
                </button>
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
