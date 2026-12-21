"use client";

import { addLabel } from "@/lib/admin/formWords";
import { buttonProps } from "./formParts";
import styles from "./subscriptions.module.css";

export default function SubscriptionsToolbar(props: {
  onAddSubscription(): void;
  income: { label: string; onOpen(): void; capture?(element: HTMLButtonElement | null): void } | null;
  onAddTag: (() => void) | null;
  captureTag?(element: HTMLButtonElement | null): void;
  filter: React.ReactNode;
}): React.JSX.Element {
  const { income, onAddTag } = props;
  return (
    <div role="group" aria-label="Subscriptions toolbar" className={styles.toolbar}>
      <button
        type="button"
        className={styles.toolbarItem}
        {...buttonProps("primary")}
        onClick={props.onAddSubscription}
      >
        {addLabel("subscription")}
      </button>
      {income && (
        <button
          type="button"
          ref={(element) => income.capture?.(element)}
          className={styles.toolbarItem}
          {...buttonProps("secondary")}
          onClick={income.onOpen}
        >
          {income.label}
        </button>
      )}
      {onAddTag && (
        <button
          type="button"
          ref={(element) => props.captureTag?.(element)}
          className={styles.toolbarItem}
          {...buttonProps("secondary")}
          onClick={onAddTag}
        >
          {addLabel("tag")}
        </button>
      )}
      {props.filter}
    </div>
  );
}
