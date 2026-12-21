"use client";

import { useEffect, useRef, useState } from "react";
import {
  checkIncome,
  incomeCents,
  INCOME_MESSAGES,
  incomeProblemMessage,
  type Income,
} from "@/lib/admin/subscriptionIncome";
import { amountText, parsePriceText, SUBSCRIPTION_CURRENCIES } from "@/lib/admin/subscriptions";
import type { IncomeLoad } from "./useSubscriptionIncome";
import { buttonStyle, inputStyle, labelStyle, Notice } from "./formParts";
import FormWindow from "./FormWindow";
import styles from "./subscriptions.module.css";

type Message = { kind: "status" | "alert"; text: string };

type Save = (amount: number, currency: string) => Promise<{ ok: true } | { ok: false; message: string }>;

function IncomeForm(props: {
  income: Income | null;
  busy: boolean;
  message: Message | null;
  setMessage(message: Message | null): void;
  onSave: Save;
  onSaved(): void;
  onDirtyChange(dirty: boolean): void;
}): React.JSX.Element {
  const { income, busy, message, setMessage, onDirtyChange } = props;
  const sending = useRef(false);
  const [amount, setAmount] = useState(income === null ? "" : income.amount.toFixed(2));
  const [currency, setCurrency] = useState<string>(income?.currency ?? "SGD");

  const dirty = amount !== (income === null ? "" : income.amount.toFixed(2)) || currency !== (income?.currency ?? "SGD");
  useEffect(() => {
    onDirtyChange(dirty);
  }, [dirty, onDirtyChange]);

  async function submit(): Promise<void> {
    if (busy || sending.current) return;
    setMessage(null);
    const parsed = parsePriceText(amount);
    const checked = checkIncome({ amount: parsed === "bad" ? amount : parsed, currency });
    if (!checked.ok) {
      setMessage({ kind: "alert", text: incomeProblemMessage(checked.problem) });
      return;
    }
    sending.current = true;
    let outcome: Awaited<ReturnType<Save>>;
    try {
      outcome = await props.onSave(checked.income.amount, checked.income.currency);
    } finally {
      sending.current = false;
    }
    if (outcome.ok) {
      setMessage({ kind: "status", text: INCOME_MESSAGES.saved });
      props.onSaved();
    } else {
      setMessage({ kind: "alert", text: outcome.message });
    }
  }

  return (
    <form
      id="income-form"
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
      {message && <Notice kind={message.kind} text={message.text} />}
    </form>
  );
}

export default function SubscriptionIncome(props: {
  load: IncomeLoad;
  busy: boolean;
  onSave: Save;
}): React.JSX.Element | null {
  const { load, busy } = props;
  const [message, setMessage] = useState<Message | null>(null);
  const [open, setOpen] = useState(false);
  const [dirty, setDirty] = useState(false);

  if (load.state === "loading") return null;
  const income = load.state === "set" ? load.income : null;

  return (
    <div role="group" aria-label="Monthly income" className={styles.incomeBox}>
      <h4 className={styles.incomeHeading}>Monthly income</h4>
      {load.state === "failed" ? (
        <Notice kind="alert" text={INCOME_MESSAGES.loadFailed} />
      ) : (
        <>
          <p className={styles.incomeLine}>
            {income === null ? INCOME_MESSAGES.notSet : amountText(income.currency, incomeCents(income))}
          </p>
          {message && !open && <Notice kind={message.kind} text={message.text} />}
          <div className={styles.actions}>
            <button
              type="button"
              style={buttonStyle}
              onClick={() => {
                setMessage(null);
                setDirty(false);
                setOpen(true);
              }}
            >
              {income === null ? "Set income" : "Change income"}
            </button>
          </div>
          {open && (
            <FormWindow
              title="Monthly income"
              thing="income"
              formId="income-form"
              dirty={dirty}
              busy={busy}
              onClose={() => setOpen(false)}
            >
              <IncomeForm
                income={income}
                busy={busy}
                message={message}
                setMessage={setMessage}
                onSave={props.onSave}
                onSaved={() => setOpen(false)}
                onDirtyChange={setDirty}
              />
            </FormWindow>
          )}
        </>
      )}
    </div>
  );
}
