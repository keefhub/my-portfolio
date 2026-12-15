"use client";

import dynamic from "next/dynamic";
import { noteText } from "@/lib/admin/budgetSlices";
import {
  BUDGET_TEXTS,
  sliceColour,
  sliceText,
  totalText,
  type Budget,
  type PieSlice,
} from "@/lib/admin/subscriptionBudget";
import styles from "./subscriptions.module.css";

const Pie = dynamic(() => import("./SubscriptionPie"), {
  ssr: false,
  loading: () => <p className={styles.note}>{BUDGET_TEXTS.chartLoading}</p>,
});

function ChartBody(props: { slices: PieSlice[]; currency: string; totalCents: number }): React.JSX.Element {
  const { slices, currency, totalCents } = props;
  return (
    <div className={styles.budgetBody}>
      <Pie slices={slices} />
      <div>
        <ul aria-label={BUDGET_TEXTS.slicesLabel} className={styles.budgetList}>
          {slices.map((slice) => (
            <li key={slice.id ?? slice.kind} className={styles.budgetItem}>
              <span
                aria-hidden="true"
                className={styles.budgetSwatch}
                style={{ background: sliceColour(slice) }}
              />
              {sliceText(slice, currency)}
            </li>
          ))}
        </ul>
        <p className={styles.budgetTotal}>{totalText(currency, totalCents)}</p>
      </div>
    </div>
  );
}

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
            <ChartBody slices={budget.slices} currency={budget.currency} totalCents={budget.totalCents} />
          )}
          {budget.notes.map((note) => (
            <p key={note.kind} className={styles.note}>
              {noteText(note)}
            </p>
          ))}
        </>
      )}
    </div>
  );
}
