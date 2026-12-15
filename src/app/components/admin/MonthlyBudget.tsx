"use client";

import dynamic from "next/dynamic";
import { spendingMonthReason } from "@/lib/admin/spending";
import {
  MONTH_PIE_TEXTS,
  noteText,
  rowText,
  sliceColour,
  totalText,
  type MonthPie,
} from "@/lib/admin/spendingFigures";
import MonthPicker from "./MonthPicker";
import styles from "./subscriptions.module.css";

const Pie = dynamic(() => import("./MonthlyBudgetPie"), {
  ssr: false,
  loading: () => <p className={styles.note}>{MONTH_PIE_TEXTS.chartLoading}</p>,
});

function List(props: { pie: MonthPie }): React.JSX.Element {
  const { pie } = props;
  return (
    <ul aria-label={MONTH_PIE_TEXTS.listLabel} className={styles.budgetList}>
      {pie.rows.map((row, index) => (
        <li key={`${row.kind}-${row.id ?? index}`} className={styles.budgetItem}>
          <span
            aria-hidden="true"
            className={styles.budgetSwatch}
            style={{ background: sliceColour(row) }}
          />
          {rowText(row, pie.currency)}
        </li>
      ))}
    </ul>
  );
}

export default function MonthlyBudget(props: {
  load: "loading" | "failed" | "ready";
  month: string;
  onMonthChange(month: string): void;
  pie: MonthPie;
}): React.JSX.Element {
  const { load, month, onMonthChange, pie } = props;
  return (
    <div role="group" aria-label={MONTH_PIE_TEXTS.title} className={styles.budget}>
      <p className={styles.budgetTitle}>{MONTH_PIE_TEXTS.title}</p>
      <div className={styles.monthBar}>
        <MonthPicker
          id="budget-month"
          label="Budget month"
          dialogLabel="Choose a budget month"
          value={month}
          onChange={onMonthChange}
          disabled={false}
          error={undefined}
          errorId="budget-month-error"
          reasonFor={spendingMonthReason}
          opensOn={() => month}
        />
      </div>
      {load === "loading" ? (
        <p className={styles.note}>{MONTH_PIE_TEXTS.loading}</p>
      ) : (
        <>
          {pie.slices.length > 0 ? (
            <div className={styles.budgetBody}>
              <Pie slices={pie.slices} />
              <div>
                <List pie={pie} />
                <p className={styles.budgetTotal}>{totalText(pie.currency, pie.totalCents)}</p>
              </div>
            </div>
          ) : pie.rows.length > 0 ? (
            <List pie={pie} />
          ) : null}
          {pie.notes.map((note, index) => (
            <p key={index} className={styles.note}>
              {noteText(note)}
            </p>
          ))}
        </>
      )}
    </div>
  );
}
