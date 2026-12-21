"use client";

import { useState } from "react";
import { parseMoneyText } from "@/lib/admin/moneyAmount";
import {
  CASH_SOURCE,
  checkSpendingEntry,
  SPENDING_MESSAGES,
  spendingMonthReason,
  spendingProblemMessage,
  type AmountOutcome,
  type Load,
  type Message,
  type SpendingAmount,
  type SpendingCard,
} from "@/lib/admin/spending";
import { amountText, type SubscriptionCurrency } from "@/lib/admin/subscriptions";
import { buttonProps, inputStyle, labelStyle, Notice } from "./formParts";
import FormWindow from "./FormWindow";
import { useFormWindow } from "./useFormWindow";
import MonthPicker from "./MonthPicker";
import styles from "./subscriptions.module.css";

function Row(props: {
  source: string;
  name: string;
  currency: SubscriptionCurrency;
  month: string;
  saved: number | null;
  busy: boolean;
  open: boolean;
  message: Message | null;
  onOpen(): void;
  onClose(): void;
  onProblem(text: string): void;
  onSave(entry: SpendingAmount): Promise<AmountOutcome>;
  onDone(outcome: AmountOutcome): void;
}): React.JSX.Element {
  const { source, name, currency, month, saved, busy } = props;
  const initial = saved === null ? "" : saved.toFixed(2);
  const [text, setText] = useState(initial);
  const amountWindow = useFormWindow(`spending-amount-form-${source}`, { open: props.open, dirty: text !== initial });

  async function save(): Promise<void> {
    const parsed = parseMoneyText(text);
    const checked = checkSpendingEntry({ source, month, amount: parsed === "bad" ? text : parsed });
    if (!checked.ok) {
      props.onProblem(spendingProblemMessage(checked.problem));
      return;
    }
    const outcome = await props.onSave({ source, month, amount: checked.entry.amount });
    if (outcome.ok) setText(checked.entry.amount.toFixed(2));
    props.onDone(outcome);
  }

  return (
    <li className={styles.areaRow}>
      <span className={styles.areaName}>{name}</span>
      <span className={styles.cardCurrency}>{currency}</span>
      <span className={styles.spendSaved}>
        {saved === null ? SPENDING_MESSAGES.notRecorded : amountText(currency, Math.round(saved * 100))}
      </span>
      <span className={styles.spendForm}>
        <button
          type="button"
          {...buttonProps("secondary")}
          aria-label={`Record amount for ${name}`}
          disabled={busy}
          onClick={() => {
            setText(initial);
            props.onOpen();
          }}
        >
          Record amount
        </button>
      </span>
      {props.open && (
        <FormWindow
          title={`Amount for ${name}`}
          thing="amount"
          formId={amountWindow.formId}
          dirty={amountWindow.dirty}
          busy={busy}
          onClose={props.onClose}
        >
          <form
            id={amountWindow.formId}
            aria-label={`Amount form for ${name}`}
            noValidate
            className={styles.cardForm}
            onSubmit={(event) => {
              event.preventDefault();
              void save();
            }}
          >
            <label htmlFor={`spending-amount-${source}`} style={labelStyle}>
              {`Amount for ${name}`}
            </label>
            <input
              id={`spending-amount-${source}`}
              type="text"
              inputMode="decimal"
              style={inputStyle}
              value={text}
              onChange={(e) => setText(e.target.value)}
            />
            {props.message && <Notice kind={props.message.kind} text={props.message.text} />}
          </form>
        </FormWindow>
      )}
    </li>
  );
}

export default function MonthlySpending(props: {
  load: Load;
  cards: SpendingCard[];
  amounts: SpendingAmount[];
  month: string;
  cashCurrency: SubscriptionCurrency;
  busy: boolean;
  onMonthChange(month: string): void;
  onSave(entry: SpendingAmount): Promise<AmountOutcome>;
}): React.JSX.Element {
  const { load, cards, amounts, month, busy } = props;
  const [message, setMessage] = useState<Message | null>(null);
  const [openSource, setOpenSource] = useState<string | null>(null);

  const savedOf = (source: string): number | null =>
    amounts.find((a) => a.source === source && a.month === month)?.amount ?? null;

  const rows: { source: string; name: string; currency: SubscriptionCurrency }[] = [
    { source: CASH_SOURCE, name: "Cash", currency: props.cashCurrency },
    ...cards.map((card) => ({ source: card.id, name: card.name, currency: card.currency })),
  ];

  function done(outcome: AmountOutcome): void {
    if (outcome.ok) setOpenSource(null);
    setMessage(
      outcome.ok ? { kind: "status", text: SPENDING_MESSAGES.saved } : { kind: "alert", text: outcome.message },
    );
  }

  return (
    <div role="group" aria-label="Monthly spending" className={styles.area}>
      <h4 className={styles.areaHeading}>Monthly spending</h4>
      {load === "loading" && <p className={styles.note}>{SPENDING_MESSAGES.loading}</p>}
      {load === "failed" && <Notice kind="alert" text={SPENDING_MESSAGES.loadFailed} />}
      {load === "ready" && message && openSource === null && <Notice kind={message.kind} text={message.text} />}
      {load !== "loading" && (
        <MonthPicker
          id="spending-month"
          label="Spending month"
          dialogLabel="Choose a spending month"
          value={month}
          onChange={(next) => {
            setMessage(null);
            props.onMonthChange(next);
          }}
          disabled={false}
          error={undefined}
          errorId="spending-month-error"
          reasonFor={spendingMonthReason}
          opensOn={() => month}
        />
      )}
      {load === "ready" && (
        <ul aria-label="Spending amounts" className={styles.areaList}>
          {rows.map((row) => (
            <Row
              key={`${month}:${row.source}`}
              {...row}
              month={month}
              saved={savedOf(row.source)}
              busy={busy}
              open={openSource === row.source}
              message={message}
              onOpen={() => {
                setMessage(null);
                setOpenSource(row.source);
              }}
              onClose={() => setOpenSource(null)}
              onProblem={(text) => setMessage({ kind: "alert", text })}
              onSave={props.onSave}
              onDone={done}
            />
          ))}
        </ul>
      )}
    </div>
  );
}
