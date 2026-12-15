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
  type SpendingAmount,
  type SpendingCard,
} from "@/lib/admin/spending";
import { amountText, type SubscriptionCurrency } from "@/lib/admin/subscriptions";
import { buttonStyle, inputStyle, Notice } from "./formParts";
import MonthPicker from "./MonthPicker";
import styles from "./subscriptions.module.css";

type Message = { kind: "status" | "alert"; text: string };
type Entry = { source: string; month: string; amount: number };

function Row(props: {
  source: string;
  name: string;
  currency: SubscriptionCurrency;
  month: string;
  saved: number | null;
  busy: boolean;
  onProblem(text: string): void;
  onSave(entry: Entry): Promise<AmountOutcome>;
  onDone(outcome: AmountOutcome): void;
}): React.JSX.Element {
  const { source, name, currency, month, saved, busy } = props;
  const [text, setText] = useState(saved === null ? "" : saved.toFixed(2));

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
    <li className={styles.spendRow}>
      <span className={styles.spendName}>{name}</span>
      <span className={styles.cardCurrency}>{currency}</span>
      <span className={styles.spendSaved}>
        {saved === null ? SPENDING_MESSAGES.notRecorded : amountText(currency, Math.round(saved * 100))}
      </span>
      <span className={styles.spendForm}>
        <input
          type="text"
          inputMode="decimal"
          aria-label={`Amount for ${name}`}
          style={{ ...inputStyle, flex: "1 1 8rem", minWidth: 0 }}
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              void save();
            }
          }}
        />
        <button type="button" style={buttonStyle} disabled={busy} onClick={() => void save()}>
          {`Save amount for ${name}`}
        </button>
      </span>
    </li>
  );
}

export default function MonthlySpending(props: {
  load: "loading" | "failed" | "ready";
  cards: SpendingCard[];
  amounts: SpendingAmount[];
  month: string;
  cashCurrency: SubscriptionCurrency;
  busy: boolean;
  onMonthChange(month: string): void;
  onSave(entry: Entry): Promise<AmountOutcome>;
}): React.JSX.Element {
  const { load, cards, amounts, month, busy } = props;
  const [message, setMessage] = useState<Message | null>(null);

  const savedOf = (source: string): number | null =>
    amounts.find((a) => a.source === source && a.month === month)?.amount ?? null;

  const rows: { source: string; name: string; currency: SubscriptionCurrency }[] = [
    { source: CASH_SOURCE, name: "Cash", currency: props.cashCurrency },
    ...cards.map((card) => ({ source: card.id, name: card.name, currency: card.currency })),
  ];

  function done(outcome: AmountOutcome): void {
    setMessage(
      outcome.ok ? { kind: "status", text: SPENDING_MESSAGES.saved } : { kind: "alert", text: outcome.message },
    );
  }

  return (
    <div role="group" aria-label="Monthly spending" className={styles.spendArea}>
      <h4 className={styles.spendHeading}>Monthly spending</h4>
      {load === "loading" && <p className={styles.note}>{SPENDING_MESSAGES.loading}</p>}
      {load === "failed" && <Notice kind="alert" text={SPENDING_MESSAGES.loadFailed} />}
      {load === "ready" && message && <Notice kind={message.kind} text={message.text} />}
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
        <>
          <ul aria-label="Spending amounts" className={styles.spendList}>
            {rows.map((row) => (
              <Row
                key={`${month}:${row.source}`}
                {...row}
                month={month}
                saved={savedOf(row.source)}
                busy={busy}
                onProblem={(text) => setMessage({ kind: "alert", text })}
                onSave={props.onSave}
                onDone={done}
              />
            ))}
          </ul>
        </>
      )}
    </div>
  );
}
