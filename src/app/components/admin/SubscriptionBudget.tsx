"use client";

import dynamic from "next/dynamic";
import {
  budgetNoteText,
  BUDGET_TEXTS,
  sliceColour,
  sliceText,
  totalText,
  type Budget,
} from "@/lib/admin/subscriptionBudget";
import styles from "./subscriptions.module.css";

const Pie = dynamic(() => import("./SubscriptionPie"), {
  ssr: false,
  loading: () => <p className={styles.note}>{BUDGET_TEXTS.chartLoading}</p>,
});

export default function SubscriptionBudget(props: { budget: Budget }): React.JSX.Element {
  const { budget } = props;
  return (
    <div role="group" aria-label={BUDGET_TEXTS.title} className={styles.budget}>
      <p className={styles.budgetTitle}>{BUDGET_TEXTS.title}</p>
      {budget.kind === "failed" ? (
        <p className={styles.note}>{BUDGET_TEXTS.failed}</p>
      ) : (
        <>
          {budget.slices.length > 0 && budget.currency !== null && (
            <div className={styles.budgetBody}>
              <Pie slices={budget.slices} />
              <div>
                <ul aria-label={BUDGET_TEXTS.slicesLabel} className={styles.budgetList}>
                  {budget.slices.map((slice, index) => (
                    <li key={slice.id ?? slice.kind} className={styles.budgetItem}>
                      <span
                        aria-hidden="true"
                        className={styles.budgetSwatch}
                        style={{ background: sliceColour(slice, index) }}
                      />
                      {sliceText(slice, budget.currency as string)}
                    </li>
                  ))}
                </ul>
                <p className={styles.budgetTotal}>{totalText(budget.currency, budget.totalCents)}</p>
              </div>
            </div>
          )}
          {budget.notes.map((note) => (
            <p key={note.kind} className={styles.note}>
              {budgetNoteText(note)}
            </p>
          ))}
        </>
      )}
    </div>
  );
}
