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
import { buttonStyle, inputStyle, labelStyle, Notice } from "./formParts";
import FormWindow from "./FormWindow";
import styles from "./subscriptions.module.css";

type Part = { kind: "rename"; tag: SubscriptionTag } | { kind: "delete"; tag: SubscriptionTag } | null;
type Message = { kind: "status" | "alert"; text: string };

export default function SubscriptionTagManager(props: {
  load: "loading" | "failed" | "ready";
  tags: SubscriptionTag[];
  busy: boolean;
  onCreate(name: string): Promise<TagOutcome>;
  onRename(id: string, name: string): Promise<TagOutcome>;
  onDelete(id: string): Promise<TagOutcome>;
  creating: boolean;
  onCreatingChange(creating: boolean): void;
}): React.JSX.Element {
  const { load, tags, busy, creating, onCreatingChange } = props;
  const [part, setPart] = useState<Part>(null);
  const [text, setText] = useState("");
  const [message, setMessage] = useState<Message | null>(null);
  const [focusBox, setFocusBox] = useState(0);
  const inWindow = creating || (part !== null && part.kind !== "delete");
  const [wasCreating, setWasCreating] = useState(false);
  if (creating !== wasCreating) {
    setWasCreating(creating);
    if (creating) {
      setMessage(null);
      setText("");
      setFocusBox((n) => n + 1);
    }
  }
  const boxRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (focusBox > 0) boxRef.current?.focus();
  }, [focusBox]);

  function open(next: Part, value: string): void {
    setMessage(null);
    setText(value);
    setPart(next);
    if (next && next.kind !== "delete") setFocusBox((n) => n + 1);
  }

  function close(): void {
    setPart(null);
    onCreatingChange(false);
  }

  function finish(outcome: TagOutcome, success: string): void {
    if (outcome.ok) {
      setPart(null);
      onCreatingChange(false);
      setMessage({ kind: "status", text: success });
    } else if (outcome.gone) {
      setPart(null);
      onCreatingChange(false);
      setMessage({ kind: "alert", text: outcome.message });
    } else {
      setMessage({ kind: "alert", text: outcome.message });
    }
  }

  async function submit(): Promise<void> {
    if (part?.kind === "delete") return;
    if (!creating && !part) return;
    const selfId = part && !creating ? part.tag.id : undefined;
    const checked = checkTagName(text, tags, selfId);
    if (!checked.ok) {
      setMessage({ kind: "alert", text: subscriptionTagProblemMessage(checked.problem) });
      return;
    }
    const name = text.trim();
    if (creating || !part) {
      finish(await props.onCreate(name), SUBSCRIPTION_TAG_MESSAGES.added);
    } else {
      finish(await props.onRename(part.tag.id, name), SUBSCRIPTION_TAG_MESSAGES.saved);
    }
  }

  async function confirm(tag: SubscriptionTag): Promise<void> {
    finish(await props.onDelete(tag.id), SUBSCRIPTION_TAG_MESSAGES.deleted);
  }

  return (
    <div role="group" aria-label="Subscription tags" className={styles.tagArea}>
      <h4 className={styles.tagHeading}>Tags</h4>
      {load === "loading" && <p className={styles.note}>{SUBSCRIPTION_TAG_MESSAGES.loading}</p>}
      {load === "failed" && <Notice kind="alert" text={SUBSCRIPTION_TAG_MESSAGES.loadFailed} />}
      {message && !inWindow && <Notice kind={message.kind} text={message.text} />}
      {(creating || (part && part.kind === "rename")) && (
        <FormWindow
          title={creating ? "Add tag" : "Rename tag"}
          thing="tag"
          formId="subscription-tag-form"
          dirty={text !== (!creating && part?.kind === "rename" ? part.tag.name : "")}
          busy={busy}
          onClose={close}
        >
        <form
          id="subscription-tag-form"
          aria-label={creating ? "New tag form" : "Rename tag form"}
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
            onChange={(e) => setText(e.target.value)}
          />
          {message && <Notice kind={message.kind} text={message.text} />}
        </form>
        </FormWindow>
      )}
      {part && part.kind === "delete" && (
        <div role="group" aria-label="Confirm tag delete" className={styles.tagConfirm}>
          <p className={styles.note}>{subscriptionTagDeleteQuestion(part.tag.name)}</p>
          <div className={styles.tagActions}>
            <button type="button" style={buttonStyle} onClick={close}>
              {LIST_MESSAGES.cancel}
            </button>
            <button
              type="button"
              style={buttonStyle}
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
                  style={buttonStyle}
                  aria-label={`Rename tag ${tag.name}`}
                  onClick={() => open({ kind: "rename", tag }, tag.name)}
                >
                  Rename
                </button>
                <button
                  type="button"
                  style={buttonStyle}
                  aria-label={`Delete tag ${tag.name}`}
                  onClick={() => open({ kind: "delete", tag }, "")}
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
