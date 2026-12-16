"use client";

import { useEffect, useRef } from "react";
import { LIST_MESSAGES } from "@/lib/admin/list";
import {
  periodText,
  priceText,
  renewalText,
  SUBSCRIPTION_MESSAGES,
  subscriptionDeleteQuestion,
  type Subscription,
} from "@/lib/admin/subscriptions";
import {
  COMING_UP_TEXT,
  isComingUp,
  nextRenewal,
  renewalDateText,
} from "@/lib/admin/subscriptionRenewal";
import {
  tagLineText,
  type SubscriptionTag,
  type TagOutcome,
} from "@/lib/admin/subscriptionTags";
import SubscriptionTagChoice from "./SubscriptionTagChoice";
import { buttonStyle, errorStyle } from "./formParts";
import styles from "./subscriptions.module.css";

export default function SubscriptionEntry(props: {
  item: Subscription;
  confirming: boolean;
  busy: boolean;
  failed: boolean;
  today: string | null;
  payment: string | null;
  tagging: {
    tags: SubscriptionTag[];
    current: SubscriptionTag | null;
    busy: boolean;
    onChoose: (tagId: string | null) => Promise<TagOutcome>;
  } | null;
  onEdit: () => void;
  onAskDelete: () => void;
  onCancelDelete: () => void;
  onConfirmDelete: () => void;
}): React.JSX.Element {
  const { item, confirming, busy, failed, today, payment, tagging, onEdit, onAskDelete, onCancelDelete, onConfirmDelete } = props;
  const cancelRef = useRef<HTMLButtonElement>(null);
  const deleteRef = useRef<HTMLButtonElement>(null);
  const cancelHandler = useRef(onCancelDelete);
  useEffect(() => {
    cancelHandler.current = onCancelDelete;
  });

  const groupRef = useRef<HTMLDivElement>(null);
  // The open confirmation keeps the focus: when it opens, and after any later render that left the focus outside it
  // (for example the theme toggle was pressed), the focus goes back to Cancel.
  useEffect(() => {
    if (!confirming) return;
    if (!groupRef.current?.contains(document.activeElement)) cancelRef.current?.focus();
  });

  useEffect(() => {
    if (!confirming) return;
    function onKey(event: KeyboardEvent): void {
      if (event.key !== "Escape") return;
      cancelHandler.current();
      deleteRef.current?.focus();
    }
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [confirming]);

  const next = today === null ? null : nextRenewal(item, today);
  return (
    <li className={styles.entry}>
      <h3 className={styles.entryName}>{item.name}</h3>
      <p className={styles.entryText}>{priceText(item)}</p>
      <p className={styles.entryText}>{periodText(item.period)}</p>
      <p className={styles.entryText}>{renewalText(item)}</p>
      {today !== null && next !== null ? (
        <>
          <p className={styles.entryText}>{renewalDateText(next)}</p>
          {isComingUp(next, today) ? <p className={styles.soon}>{COMING_UP_TEXT}</p> : null}
        </>
      ) : null}
      {tagging !== null ? (
        <>
          <p className={styles.entryTag}>{tagLineText(tagging.current)}</p>
          <SubscriptionTagChoice
            name={item.name}
            tags={tagging.tags}
            currentId={tagging.current?.id ?? null}
            busy={tagging.busy}
            onChoose={tagging.onChoose}
          />
        </>
      ) : null}
      {payment !== null ? <p className={styles.entryPayment}>{payment}</p> : null}
      <div className={styles.entryActions}>
        <button type="button" style={buttonStyle} aria-label={`Edit ${item.name}`} onClick={onEdit}>
          Edit
        </button>
        <button
          type="button"
          style={buttonStyle}
          aria-label={`Delete ${item.name}`}
          ref={deleteRef}
          onClick={onAskDelete}
        >
          Delete
        </button>
      </div>
      {confirming ? (
        <div ref={groupRef} role="group" aria-label="Confirm delete" className={styles.confirm}>
          <p className={styles.question}>{subscriptionDeleteQuestion(item.name)}</p>
          {failed ? (
            <p role="alert" style={{ ...errorStyle, color: "var(--foreground)", fontWeight: 600 }}>
              {SUBSCRIPTION_MESSAGES.deleteFailed}
            </p>
          ) : null}
          <div className={styles.actions}>
            <button
              type="button"
              style={buttonStyle}
              disabled={busy}
              ref={cancelRef}
              onClick={() => {
                onCancelDelete();
                deleteRef.current?.focus();
              }}
            >
              {LIST_MESSAGES.cancel}
            </button>
            <button type="button" style={buttonStyle} disabled={busy} onClick={onConfirmDelete}>
              Confirm delete
            </button>
          </div>
        </div>
      ) : null}
    </li>
  );
}
