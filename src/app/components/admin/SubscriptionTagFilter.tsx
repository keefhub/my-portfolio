"use client";

import {
  ALL_SUBSCRIPTIONS,
  filterActive,
  filterCountText,
  SUBSCRIPTION_FILTER_TEXTS,
  type SubscriptionFilterChoice,
} from "@/lib/admin/subscriptionFilter";
import type { SubscriptionTag } from "@/lib/admin/subscriptionTags";
import styles from "./subscriptions.module.css";

export default function SubscriptionTagFilter(props: {
  tags: SubscriptionTag[];
  choice: SubscriptionFilterChoice;
  onChoose(choice: SubscriptionFilterChoice): void;
}): React.JSX.Element {
  const { tags, choice, onChoose } = props;
  const active = filterActive(choice);

  function option(
    key: string,
    text: string,
    pressed: boolean,
    next: SubscriptionFilterChoice,
  ): React.JSX.Element {
    return (
      <button
        key={key}
        type="button"
        aria-pressed={pressed}
        className={`${styles.filterButton}${pressed ? ` ${styles.filterButtonOn}` : ""}`}
        onClick={() => {
          if (!pressed) onChoose(next);
        }}
      >
        {pressed ? <span aria-hidden="true">✓ </span> : null}
        {text}
      </button>
    );
  }

  return (
      <div
        role="group"
        aria-label={SUBSCRIPTION_FILTER_TEXTS.groupLabel}
        className={styles.filterGroup}
      >
        {tags.map((tag) =>
          option(
            tag.id,
            tag.name,
            choice.kind === "tag" && choice.tagId === tag.id,
            { kind: "tag", tagId: tag.id },
          ),
        )}
        {option(
          "untagged",
          SUBSCRIPTION_FILTER_TEXTS.untagged,
          choice.kind === "untagged",
          { kind: "untagged" },
        )}
        {active && (
          <button
            type="button"
            className={styles.filterButton}
            onClick={() => onChoose(ALL_SUBSCRIPTIONS)}
          >
            {SUBSCRIPTION_FILTER_TEXTS.clear}
          </button>
        )}
      </div>
  );
}

export function SubscriptionFilterStatus(props: {
  choice: SubscriptionFilterChoice;
  shown: number;
  total: number;
}): React.JSX.Element | null {
  const { choice, shown, total } = props;
  const active = filterActive(choice);
  if (!active) return null;
  return (
    <>
      {active && (
        <p role="status" className={styles.filterStatus}>
          {filterCountText(shown, total)}
          {/* a trailing space keeps the count's end apart from the next text in the section's text content */}
          {" "}
        </p>
      )}
      {active && shown === 0 && (
        <p className={styles.filterEmpty}>
          {choice.kind === "untagged"
            ? SUBSCRIPTION_FILTER_TEXTS.noneUntagged
            : SUBSCRIPTION_FILTER_TEXTS.noTagMatch}
        </p>
      )}
    </>
  );
}
