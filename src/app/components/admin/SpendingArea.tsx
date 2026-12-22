"use client";

import { useState } from "react";
import type { Subscription } from "@/lib/admin/subscriptions";
import SpendingCards from "./SpendingCards";
import MonthlySpending from "./MonthlySpending";
import SpendingOffsets from "./SpendingOffsets";
import MonthlyBudget from "./MonthlyBudget";
import YearlySpending from "./YearlySpending";
import { useSpending, type SpendingStore } from "./useSpending";
import type { SubscriptionPayment } from "@/lib/admin/subscriptionPayment";
import type { CardOutcome } from "@/lib/admin/spending";
import { currentSpendingMonth } from "@/lib/admin/spending";
import { buildMonthPie, buildYearBars, chartCurrency, type PlainIncome } from "@/lib/admin/spendingFigures";

function yearOf(month: string): number {
  return Number(month.slice(0, 4));
}

export default function SpendingArea(props: {
  subscriptions: Subscription[];
  today: string | null;
  income: PlainIncome | null;
  spendingStore?: SpendingStore;
  onCardsChange?: () => void;
  payments?: readonly SubscriptionPayment[] | null;
  paymentsFailed?: boolean;
}): React.JSX.Element {
  const [chosenMonth, setChosenMonth] = useState<string | null>(null);
  const [pieMonth, setPieMonth] = useState<string | null>(null);
  const [chartYear, setChartYear] = useState<number | null>(null);
  const currentMonth = currentSpendingMonth(props.today);
  const spendingMonth = chosenMonth ?? currentMonth;
  const budgetMonth = pieMonth ?? currentMonth;
  const entryYear = yearOf(spendingMonth);
  const budgetYear = yearOf(budgetMonth);
  const barsYear = chartYear ?? yearOf(currentMonth);
  const spending = useSpending(
    props.spendingStore,
    Array.from(new Set([entryYear, budgetYear, barsYear])),
    [spendingMonth, budgetMonth, `${barsYear}-01`],
  );
  const { onCardsChange } = props;
  function reporting<A extends unknown[]>(
    run: (...args: A) => Promise<CardOutcome>,
  ): (...args: A) => Promise<CardOutcome> {
    return async (...args: A) => {
      const outcome = await run(...args);
      if (outcome.ok) onCardsChange?.();
      return outcome;
    };
  }
  const entryState = spending.amountsOf(entryYear);
  const pieState = spending.amountsOf(budgetYear);
  const barsState = spending.amountsOf(barsYear);
  const income = props.income;
  const offsets = spending.offsets.load === "ready" ? spending.offsets.list : null;
  const offsetsFailed = spending.offsets.load === "failed";
  const monthPie = income && buildMonthPie({
    subscriptions: props.subscriptions,
    income,
    cards: pieState.load === "failed" ? null : spending.cards,
    amounts: pieState.load === "failed" ? null : pieState.amounts,
    month: budgetMonth,
    payments: props.payments,
    paymentsFailed: props.paymentsFailed,
    offsets,
    offsetsFailed,
  });
  const yearBars = income && buildYearBars({
    subscriptions: props.subscriptions,
    income,
    cards: barsState.load === "failed" ? null : spending.cards,
    amounts: barsState.load === "failed" ? null : barsState.amounts,
    year: barsYear,
    payments: props.payments,
    paymentsFailed: props.paymentsFailed,
    offsets,
    offsetsFailed,
  });

  return (
    <>
      {monthPie && (
        <MonthlyBudget
          load={pieState.load}
          month={budgetMonth}
          onMonthChange={setPieMonth}
          pie={monthPie}
        />
      )}
      {yearBars && (
        <YearlySpending
          load={barsState.load}
          year={barsYear}
          onYearChange={setChartYear}
          bars={yearBars}
          currentMonth={currentMonth}
        />
      )}
      <SpendingCards
        load={spending.load}
        cards={spending.cards}
        busy={spending.busy}
        onAdd={reporting(spending.addCard)}
        onRename={reporting(spending.renameCard)}
        onDelete={reporting(spending.removeCard)}
      />
      <MonthlySpending
        load={entryState.load}
        cards={spending.cards}
        amounts={entryState.amounts}
        month={spendingMonth}
        cashCurrency={chartCurrency(income ?? { state: "not-set" })}
        busy={spending.busy}
        onMonthChange={setChosenMonth}
        onSave={spending.saveAmount}
      />
      <SpendingOffsets
        load={spending.offsets.load}
        offsets={spending.offsets.list}
        cards={spending.cards}
        month={spendingMonth}
        cashCurrency={chartCurrency(income ?? { state: "not-set" })}
        busy={spending.busy}
        onAdd={spending.addOffset}
        onChange={spending.changeOffset}
        onDelete={spending.removeOffset}
        onRetry={spending.retryOffsets}
      />
    </>
  );
}
