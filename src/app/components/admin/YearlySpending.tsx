"use client";

import dynamic from "next/dynamic";
import { useState } from "react";
import { sliceColour } from "@/lib/admin/budgetSlices";
import { SPENDING_YEARS, type Load } from "@/lib/admin/spending";
import {
  incomeLineText,
  openingMonthIndex,
  noteText,
  sourceYearText,
  YEAR_BARS_TEXTS,
  type YearBars,
} from "@/lib/admin/spendingFigures";
import BudgetSwatchList from "./BudgetSwatchList";
import YearMonthChoice from "./YearMonthChoice";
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
  load: Load;
  year: number;
  onYearChange(year: number): void;
  bars: YearBars;
  currentMonth: string;
}): React.JSX.Element {
  const { load, year, onYearChange, bars, currentMonth } = props;
  const [choice, setChoice] = useState<{ year: number; index: number } | null>(null);
  const chosen = choice !== null && choice.year === bars.year ? choice.index : openingMonthIndex(bars, currentMonth);
  const [showAll, setShowAll] = useState(false);
  const choose = (index: number): void => setChoice({ year: bars.year, index });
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
              {drawn && <Chart bars={bars} chosen={chosen} onChoose={choose} />}
              {bars.incomeCents !== null && (
                <p>{incomeLineText(bars.currency, bars.incomeCents)}</p>
              )}
              <YearMonthChoice
                bars={bars}
                chosen={chosen}
                onChoose={choose}
                showAll={showAll}
                onShowAllChange={setShowAll}
              />
              <BudgetSwatchList
                label={YEAR_BARS_TEXTS.sourcesLabel}
                rows={bars.sources.map((source) => ({
                  key: source.key,
                  colour: sliceColour(source),
                  text: sourceYearText(source, bars.currency),
                }))}
              />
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
