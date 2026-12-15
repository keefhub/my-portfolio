"use client";

import dynamic from "next/dynamic";
import { SPENDING_YEARS } from "@/lib/admin/spending";
import {
  incomeLineText,
  monthLineText,
  noteText,
  sliceColour,
  sourceYearText,
  YEAR_BARS_TEXTS,
  type YearBars,
} from "@/lib/admin/spendingFigures";
import { inputStyle, labelStyle } from "./formParts";
import styles from "./subscriptions.module.css";

const Chart = dynamic(() => import("./YearlySpendingBars"), {
  ssr: false,
  loading: () => <p className={styles.note}>{YEAR_BARS_TEXTS.chartLoading}</p>,
});

const YEARS = Array.from(
  { length: SPENDING_YEARS.last - SPENDING_YEARS.first + 1 },
  (_, index) => SPENDING_YEARS.first + index,
);

export default function YearlySpending(props: {
  load: "loading" | "failed" | "ready";
  year: number;
  onYearChange(year: number): void;
  bars: YearBars;
}): React.JSX.Element {
  const { load, year, onYearChange, bars } = props;
  const drawn = bars.incomeCents !== null || bars.months.some((m) => m.segments.length > 0);
  return (
    <div role="group" aria-label={YEAR_BARS_TEXTS.title} className={styles.budget}>
      <p className={styles.budgetTitle}>{YEAR_BARS_TEXTS.title}</p>
      <div className={styles.monthBar}>
        <label htmlFor="yearly-year" style={labelStyle}>
          {YEAR_BARS_TEXTS.yearLabel}
        </label>
        <select
          id="yearly-year"
          style={inputStyle}
          value={String(year)}
          onChange={(event) => onYearChange(Number(event.target.value))}
        >
          {YEARS.map((y) => (
            <option key={y} value={String(y)}>
              {y}
            </option>
          ))}
        </select>
      </div>
      {load === "loading" ? (
        <p className={styles.note}>{YEAR_BARS_TEXTS.loading}</p>
      ) : (
        <>
          {bars.months.length > 0 && (
            <div className={styles.yearBody}>
              {drawn && <Chart bars={bars} />}
              {bars.incomeCents !== null && (
                <p>{incomeLineText(bars.currency, bars.incomeCents)}</p>
              )}
              <ul aria-label={YEAR_BARS_TEXTS.amountsLabel} className={styles.budgetList}>
                {bars.months.map((month) => (
                  <li key={month.month} className={styles.budgetItem}>
                    {monthLineText(month, bars.currency)}
                  </li>
                ))}
              </ul>
              <ul aria-label={YEAR_BARS_TEXTS.sourcesLabel} className={styles.budgetList}>
                {bars.sources.map((source) => (
                  <li key={source.key} className={styles.budgetItem}>
                    <span
                      aria-hidden="true"
                      className={styles.budgetSwatch}
                      style={{ background: sliceColour(source) }}
                    />
                    {sourceYearText(source, bars.currency)}
                  </li>
                ))}
              </ul>
            </div>
          )}
          {bars.notes.map((note, index) => (
            <p key={index} className={styles.note}>
              {noteText(note)}
            </p>
          ))}
        </>
      )}
    </div>
  );
}
