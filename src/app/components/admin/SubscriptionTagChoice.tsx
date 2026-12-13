"use client";

import { useRef, useState } from "react";
import { LIST_MESSAGES } from "@/lib/admin/list";
import {
  SUBSCRIPTION_TAG_MESSAGES,
  type SubscriptionTag,
  type TagOutcome,
} from "@/lib/admin/subscriptionTags";
import { buttonStyle } from "./formParts";
import styles from "./subscriptions.module.css";

export default function SubscriptionTagChoice(props: {
  name: string;
  tags: SubscriptionTag[];
  currentId: string | null;
  busy: boolean;
  onChoose: (tagId: string | null) => Promise<TagOutcome>;
}): React.JSX.Element {
  const { name, tags, currentId, busy, onChoose } = props;
  const [open, setOpen] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const openerRef = useRef<HTMLButtonElement>(null);

  function close(): void {
    setOpen(false);
    openerRef.current?.focus();
  }

  async function choose(tagId: string | null): Promise<void> {
    setMessage(null);
    if (tagId === currentId) {
      close();
      return;
    }
    close();
    const outcome = await onChoose(tagId);
    if (!outcome.ok) setMessage(outcome.message);
  }

  return (
    <>
      <button
        type="button"
        style={buttonStyle}
        ref={openerRef}
        aria-expanded={open}
        disabled={busy}
        onClick={() => setOpen((value) => !value)}
      >
        {`Choose tag for ${name}`}
      </button>
      {open ? (
        <div role="group" aria-label={`Tag choice for ${name}`} className={styles.tagChoice}>
          {tags.length === 0 ? (
            <span>{SUBSCRIPTION_TAG_MESSAGES.noTagsToChoose}</span>
          ) : (
            <div className={styles.tagChoiceOptions}>
              {tags.map((tag) => (
                <button
                  key={tag.id}
                  type="button"
                  className={styles.tagChoiceButton}
                  style={buttonStyle}
                  disabled={busy}
                  aria-pressed={tag.id === currentId}
                  onClick={() => void choose(tag.id)}
                >
                  {tag.name}
                </button>
              ))}
            </div>
          )}
          {currentId !== null ? (
            <button type="button" style={buttonStyle} disabled={busy} onClick={() => void choose(null)}>
              Remove tag
            </button>
          ) : null}
          <button type="button" style={buttonStyle} disabled={busy} onClick={close}>
            {LIST_MESSAGES.cancel}
          </button>
        </div>
      ) : null}
      {message !== null ? (
        <p role="alert" className={styles.tagChoiceAlert}>
          {message}
        </p>
      ) : null}
    </>
  );
}
