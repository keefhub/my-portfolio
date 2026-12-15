"use client";

import { useState } from "react";
import type { Subscription, SubscriptionCurrency } from "@/lib/admin/subscriptions";
import SpendingCards from "./SpendingCards";
import MonthlySpending from "./MonthlySpending";
import MonthlyBudget from "./MonthlyBudget";
import YearlySpending from "./YearlySpending";
import { useSpending, type SpendingStore } from "./useSpending";
import { currentSpendingMonth } from "@/lib/admin/spending";
import { buildMonthPie, buildYearBars, type PlainIncome } from "@/lib/admin/spendingFigures";

type Load = "loading" | "failed" | "ready";

function yearOf(month: string): number {
  return Number(month.slice(0, 4));
}

function mergeLoad(base: Load, year: Load): Load {
  if (base === "failed" || year === "failed") return "failed";
  if (base === "loading" || year === "loading") return "loading";
  return "ready";
}

export default function SpendingArea(props: {
  subscriptions: Subscription[];
  today: string | null;
  income: PlainIncome;
  incomeReady: boolean;
  cashCurrency: SubscriptionCurrency;
  spendingStore?: SpendingStore;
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
    [spendingMonth, budgetMonth, barsYear],
  );

  const entryState = spending.amountsOf(entryYear);
  const spendingLoad = mergeLoad(spending.load, entryState.load);

  const pieState = spending.amountsOf(budgetYear);
  const pieLoad = mergeLoad(spending.load, pieState.load);
  const monthPie = buildMonthPie({
    subscriptions: props.subscriptions,
    income: props.income,
    cards: pieLoad === "failed" ? null : spending.cards,
    amounts: pieLoad === "failed" ? null : pieState.amounts,
    month: budgetMonth,
  });

  const barsState = spending.amountsOf(barsYear);
  const barsLoad = mergeLoad(spending.load, barsState.load);
  const yearBars = buildYearBars({
    subscriptions: props.subscriptions,
    income: props.income,
    cards: barsLoad === "failed" ? null : spending.cards,
    amounts: barsLoad === "failed" ? null : barsState.amounts,
    year: barsYear,
  });

  return (
    <>
      <SpendingCards
        load={spending.load}
        cards={spending.cards}
        busy={spending.busy}
        onAdd={spending.addCard}
        onRename={spending.renameCard}
        onDelete={spending.removeCard}
      />
      <MonthlySpending
        load={spendingLoad}
        cards={spending.cards}
        amounts={entryState.amounts}
        month={spendingMonth}
        cashCurrency={props.cashCurrency}
        busy={spending.busy}
        onMonthChange={setChosenMonth}
        onSave={spending.saveAmount}
      />
      {props.incomeReady && (
        <MonthlyBudget
          load={pieLoad}
          month={budgetMonth}
          onMonthChange={setPieMonth}
          pie={monthPie}
        />
      )}
      {props.incomeReady && (
        <YearlySpending
          load={barsLoad}
          year={barsYear}
          onYearChange={setChartYear}
          bars={yearBars}
        />
      )}
    </>
  );
}
