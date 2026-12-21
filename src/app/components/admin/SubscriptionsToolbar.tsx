"use client";

import { addLabel } from "@/lib/admin/formWords";
import { buttonClass, buttonProps } from "./formParts";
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
        {...buttonProps("primary")}
        className={buttonClass("primary", styles.toolbarItem)}
        onClick={props.onAddSubscription}
      >
        {addLabel("subscription")}
      </button>
      {income && (
        <button
          type="button"
          ref={(element) => income.capture?.(element)}
          {...buttonProps("secondary")}
          className={buttonClass("secondary", styles.toolbarItem)}
          onClick={income.onOpen}
        >
          {income.label}
        </button>
      )}
      {onAddTag && (
        <button
          type="button"
          ref={(element) => props.captureTag?.(element)}
          {...buttonProps("secondary")}
          className={buttonClass("secondary", styles.toolbarItem)}
          onClick={onAddTag}
        >
          {addLabel("tag")}
        </button>
      )}
      {props.filter}
    </div>
  );
}
