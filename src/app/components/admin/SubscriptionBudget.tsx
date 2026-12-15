"use client";

import dynamic from "next/dynamic";
import { noteText } from "@/lib/admin/budgetSlices";
import {
  BUDGET_TEXTS,
  tagSliceColour,
  tagSliceText,
  tagTotalText,
  type Budget,
  type TagSlice,
} from "@/lib/admin/subscriptionBudget";
import BudgetSwatchList from "./BudgetSwatchList";
import styles from "./subscriptions.module.css";

const Pie = dynamic(() => import("./SubscriptionPie"), {
  ssr: false,
  loading: () => <p className={styles.note}>{BUDGET_TEXTS.chartLoading}</p>,
});

function ChartBody(props: { slices: TagSlice[]; currency: string; totalCents: number }): React.JSX.Element {
  const { slices, currency, totalCents } = props;
  return (
    <div className={styles.budgetBody}>
      <Pie slices={slices} />
      <div>
        <BudgetSwatchList
          label={BUDGET_TEXTS.slicesLabel}
          rows={slices.map((slice) => ({
            key: slice.id ?? slice.kind,
            colour: tagSliceColour(slice),
            text: tagSliceText(slice, currency),
          }))}
        />
        <p className={styles.budgetTotal}>{tagTotalText(currency, totalCents)}</p>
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
