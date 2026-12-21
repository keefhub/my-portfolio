"use client";

import { useRef } from "react";
import { sliceColour } from "@/lib/admin/budgetSlices";
import {
  detailIncomeText,
  detailLeftOverText,
  detailTotalText,
  monthIndexAfterKey,
  monthLineText,
  YEAR_BARS_TEXTS,
  YEAR_MONTH_TEXTS,
  yearMonthDetail,
  type YearBars,
} from "@/lib/admin/spendingFigures";
import { amountText } from "@/lib/admin/subscriptions";
import BudgetSwatchList from "./BudgetSwatchList";
import { buttonProps } from "./formParts";
import styles from "./subscriptions.module.css";

export default function YearMonthChoice(props: {
  bars: YearBars;
  chosen: number;
  onChoose(index: number): void;
  showAll: boolean;
  onShowAllChange(showAll: boolean): void;
}): React.JSX.Element {
  const { bars, chosen, onChoose, showAll, onShowAllChange } = props;
  const buttons = useRef<(HTMLButtonElement | null)[]>([]);
  const detail = yearMonthDetail(bars, chosen);

  function onKeyDown(event: React.KeyboardEvent<HTMLButtonElement>, index: number): void {
    const next = monthIndexAfterKey(index, event.key);
    if (next === null) return;
    event.preventDefault();
    onChoose(next);
    buttons.current[next]?.focus();
  }

  return (
    <div className={styles.yearChoice}>
      <div role="group" aria-label={YEAR_MONTH_TEXTS.monthsLabel} className={styles.monthButtons}>
        {bars.months.map((month, index) => (
          <button
            key={month.month}
            type="button"
            ref={(node) => {
              buttons.current[index] = node;
            }}
            {...buttonProps("secondary")}
            aria-label={month.name}
            aria-pressed={index === chosen}
            tabIndex={index === chosen ? 0 : -1}
            className={styles.monthButton}
            onClick={() => onChoose(index)}
            onKeyDown={(event) => onKeyDown(event, index)}
          >
            {month.name.slice(0, 3)}
          </button>
        ))}
      </div>
      <div className={styles.monthDetail}>
        <p className={styles.budgetTitle}>{`${detail.name} ${bars.year}`}</p>
        {detail.recorded ? (
          <>
            <BudgetSwatchList
              label={YEAR_MONTH_TEXTS.breakdownLabel}
              rows={detail.segments.map((segment) => ({
                key: segment.key,
                colour: sliceColour(segment),
                // BudgetSwatchList only prints `text`, so a node renders the name and the amount as two elements.
                text: (
                  <>
                    <span>{segment.name}</span> <span>{amountText(bars.currency, segment.cents)}</span>
                  </>
                ) as unknown as string,
              }))}
            />
            <p>{detailTotalText(bars.currency, detail.totalCents)}</p>
            {detail.incomeCents !== null && <p>{detailIncomeText(bars.currency, detail.incomeCents)}</p>}
            {detail.leftOverCents !== null && <p>{detailLeftOverText(bars.currency, detail.leftOverCents)}</p>}
          </>
        ) : (
          <p className={styles.note}>{YEAR_MONTH_TEXTS.nothingRecorded}</p>
        )}
      </div>
      <button
        type="button"
        {...buttonProps("secondary")}
        aria-expanded={showAll}
        onClick={() => onShowAllChange(!showAll)}
      >
        {YEAR_MONTH_TEXTS.showAll}
      </button>
      {showAll && (
        <ul aria-label={YEAR_BARS_TEXTS.amountsLabel} className={styles.budgetList}>
          {bars.months.map((month, index) => (
            <li key={month.month} className={styles.budgetItem}>
              <button
                type="button"
                {...buttonProps("quiet")}
                aria-pressed={index === chosen}
                onClick={() => onChoose(index)}
              >
                {month.name}
              </button>
              {monthLineText(month, bars.currency).slice(month.name.length)}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
