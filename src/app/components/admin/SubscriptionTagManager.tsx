"use client";

import { useState } from "react";
import { LIST_MESSAGES } from "@/lib/admin/list";
import { checkTagName } from "@/lib/admin/taskTags";
import {
  SUBSCRIPTION_TAG_MESSAGES,
  subscriptionTagDeleteQuestion,
  subscriptionTagProblemMessage,
  type SubscriptionTag,
  type TagOutcome,
} from "@/lib/admin/subscriptionTags";
import { buttonProps, Notice } from "./formParts";
import FormWindow from "./FormWindow";
import NameForm from "./NameForm";
import { useFormWindow } from "./useFormWindow";
import styles from "./subscriptions.module.css";

export type Part =
  | { kind: "new" }
  | { kind: "rename"; tag: SubscriptionTag }
  | { kind: "delete"; tag: SubscriptionTag }
  | null;
type Message = { kind: "status" | "alert"; text: string };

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
  const [formError, setFormError] = useState<{ key: string; message: Message } | null>(null);
  const formKey = part && part.kind !== "delete" ? (part.kind === "new" ? "new" : part.tag.id) : "";
  const inWindow = part !== null && part.kind !== "delete";
  const windowState = useFormWindow("subscription-tag-form", { open: inWindow });

  function open(next: Part): void {
    setMessage(null);
    setFormError(null);
    onPartChange(next);
  }

  function close(): void {
    setMessage(null);
    setFormError(null);
    onPartChange(null);
  }

  // Returns the failure to show inside the window, or null when the window closed or the message moved outside.
  function finish(outcome: TagOutcome, success: string): Message | null {
    if (outcome.ok) {
      setMessage({ kind: "status", text: success });
      setFormError(null);
      onPartChange(null);
      return null;
    }
    const failure: Message = { kind: "alert", text: outcome.message };
    if (outcome.gone) {
      setMessage(failure);
      setFormError(null);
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

  async function submitName(key: string, name: string): Promise<void> {
    if (!part || part.kind === "delete") return;
    const checked = checkTagName(name, tags, part.kind === "rename" ? part.tag.id : undefined);
    if (!checked.ok) {
      setFormError({ key, message: { kind: "alert", text: subscriptionTagProblemMessage(checked.problem) } });
      return;
    }
    const failure = await submit(name.trim());
    if (failure) setFormError({ key, message: failure });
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
          <NameForm
            key={formKey}
            initial={part.kind === "rename" ? part.tag.name : ""}
            busy={busy}
            message={undefined}
            formId={windowState.formId}
            label="Tag name"
            ariaLabel={part.kind === "new" ? "New tag form" : "Rename tag form"}
            inputId="subscription-tag-name"
            errorSlot={
              formError && formError.key === formKey ? (
                <Notice kind={formError.message.kind} text={formError.message.text} />
              ) : (
                <></>
              )
            }
            onSubmit={(typed) => submitName(formKey, typed)}
            onCancel={close}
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
