"use client";

import { useState } from "react";
import {
  checkIncome,
  INCOME_MESSAGES,
  incomeProblemMessage,
  type Income,
} from "@/lib/admin/subscriptionIncome";
import { amountText, parsePriceText, SUBSCRIPTION_CURRENCIES } from "@/lib/admin/subscriptions";
import { buttonStyle, inputStyle, labelStyle, Notice } from "./formParts";
import styles from "./subscriptions.module.css";

type Message = { kind: "status" | "alert"; text: string };

function amountOf(income: Income | null): string {
  return income === null ? "" : income.amount.toFixed(2);
}

export default function SubscriptionIncome(props: {
  load: "loading" | "failed" | "not-set" | "set";
  income: Income | null;
  busy: boolean;
  onSave(amount: number, currency: string): Promise<{ ok: true } | { ok: false; message: string }>;
}): React.JSX.Element | null {
  const { load, income, busy } = props;
  const [amount, setAmount] = useState(amountOf(income));
  const [currency, setCurrency] = useState<string>(income?.currency ?? "SGD");
  const [seen, setSeen] = useState<Income | null>(income);
  const [message, setMessage] = useState<Message | null>(null);

  if (seen !== income) {
    setSeen(income);
    setAmount(amountOf(income));
    setCurrency(income?.currency ?? "SGD");
  }

  if (load === "loading") return null;

  async function submit(): Promise<void> {
    setMessage(null);
    const parsed = parsePriceText(amount);
    const checked = checkIncome({ amount: parsed === "bad" ? amount : parsed, currency });
    if (checked !== null || parsed === "bad" || parsed === null) {
      setMessage({ kind: "alert", text: incomeProblemMessage(checked ?? "amount-required") });
      return;
    }
    const outcome = await props.onSave(parsed, currency);
    setMessage(
      outcome.ok
        ? { kind: "status", text: INCOME_MESSAGES.saved }
        : { kind: "alert", text: outcome.message },
    );
  }

  return (
    <div role="group" aria-label="Monthly income" className={styles.incomeBox}>
      <h4 className={styles.incomeHeading}>Monthly income</h4>
      {load === "failed" ? (
        <Notice kind="alert" text={INCOME_MESSAGES.loadFailed} />
      ) : (
        <>
          <p className={styles.incomeLine}>
            {income === null
              ? INCOME_MESSAGES.notSet
              : amountText(income.currency, Math.round(income.amount * 100))}
          </p>
          <form
            aria-label="Monthly income form"
            noValidate
            className={styles.incomeForm}
            onSubmit={(event) => {
              event.preventDefault();
              void submit();
            }}
          >
            <div className={styles.incomeFields}>
              <div className={styles.field}>
                <label htmlFor="income-amount" className={styles.label} style={labelStyle}>
                  Income amount
                </label>
                <input
                  id="income-amount"
                  type="text"
                  inputMode="decimal"
                  style={inputStyle}
                  value={amount}
                  onChange={(e) => setAmount(e.target.value)}
                />
              </div>
              <div className={styles.field}>
                <label htmlFor="income-currency" className={styles.label} style={labelStyle}>
                  Income currency
                </label>
                <select
                  id="income-currency"
                  style={inputStyle}
                  value={currency}
                  onChange={(e) => setCurrency(e.target.value)}
                >
                  {SUBSCRIPTION_CURRENCIES.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </div>
            </div>
            <div className={styles.actions}>
              <button type="submit" style={buttonStyle} disabled={busy}>
                Save income
              </button>
            </div>
            {message && <Notice kind={message.kind} text={message.text} />}
          </form>
        </>
      )}
    </div>
  );
}
