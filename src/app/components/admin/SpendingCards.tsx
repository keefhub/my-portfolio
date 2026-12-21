"use client";

import { useEffect, useRef, useState } from "react";
import { addLabel } from "@/lib/admin/formWords";
import { LIST_MESSAGES } from "@/lib/admin/list";
import {
  CARD_MESSAGES,
  cardDeleteQuestion,
  cardProblemMessage,
  checkCard,
  checkCardRename,
  type CardOutcome,
  type Load,
  type Message,
  type SpendingCard,
} from "@/lib/admin/spending";
import { SUBSCRIPTION_CURRENCIES } from "@/lib/admin/subscriptions";
import { buttonProps, inputStyle, labelStyle, Notice } from "./formParts";
import FormWindow from "./FormWindow";
import { useFormWindow } from "./useFormWindow";
import styles from "./subscriptions.module.css";

type Part = { kind: "new" } | { kind: "rename"; card: SpendingCard } | { kind: "delete"; card: SpendingCard } | null;

export default function SpendingCards(props: {
  load: Load;
  cards: SpendingCard[];
  busy: boolean;
  onAdd(name: string, currency: string): Promise<CardOutcome>;
  onRename(id: string, name: string): Promise<CardOutcome>;
  onDelete(id: string): Promise<CardOutcome>;
}): React.JSX.Element {
  const { load, cards, busy } = props;
  const [part, setPart] = useState<Part>(null);
  const [text, setText] = useState("");
  const [currency, setCurrency] = useState<string>(SUBSCRIPTION_CURRENCIES[0]);
  const [message, setMessage] = useState<Message | null>(null);
  const newRef = useRef<HTMLButtonElement>(null);
  const boxRef = useRef<HTMLInputElement>(null);
  const [focusBox, setFocusBox] = useState(0);
  const inWindow = part !== null && part.kind !== "delete";
  const cardWindow = useFormWindow("spending-card-form", {
    open: inWindow,
    dirty:
      part === null || part.kind === "delete"
        ? false
        : part.kind === "new"
          ? text !== "" || currency !== SUBSCRIPTION_CURRENCIES[0]
          : text !== part.card.name,
  });

  useEffect(() => {
    if (focusBox > 0) boxRef.current?.focus();
  }, [focusBox]);

  function open(next: Part, value: string): void {
    setMessage(null);
    setText(value);
    setCurrency(SUBSCRIPTION_CURRENCIES[0]);
    setPart(next);
    if (next && next.kind !== "delete") setFocusBox((n) => n + 1);
  }

  function close(): void {
    setPart(null);
    newRef.current?.focus();
  }

  function finish(outcome: CardOutcome, success: string): void {
    if (outcome.ok) {
      setPart(null);
      setMessage({ kind: "status", text: success });
      newRef.current?.focus();
    } else if (outcome.gone) {
      setPart(null);
      setMessage({ kind: "alert", text: outcome.message });
      newRef.current?.focus();
    } else {
      setMessage({ kind: "alert", text: outcome.message });
    }
  }

  async function submit(): Promise<void> {
    if (!part || part.kind === "delete") return;
    if (part.kind === "new") {
      const checked = checkCard({ name: text, currency }, cards);
      if (!checked.ok) {
        setMessage({ kind: "alert", text: cardProblemMessage(checked.problem) });
        return;
      }
      finish(await props.onAdd(checked.name, checked.currency), CARD_MESSAGES.added);
    } else {
      const checked = checkCardRename(text, cards, part.card.id);
      if (!checked.ok) {
        setMessage({ kind: "alert", text: cardProblemMessage(checked.problem) });
        return;
      }
      finish(await props.onRename(part.card.id, checked.name), CARD_MESSAGES.saved);
    }
  }

  async function confirm(card: SpendingCard): Promise<void> {
    finish(await props.onDelete(card.id), CARD_MESSAGES.deleted);
  }

  return (
    <div role="group" aria-label="Spending cards" className={styles.area}>
      <h4 className={styles.areaHeading}>Cards</h4>
      {load === "loading" && <p className={styles.note}>{CARD_MESSAGES.loading}</p>}
      {load === "failed" && <Notice kind="alert" text={CARD_MESSAGES.loadFailed} />}
      {load === "ready" && (
        <>
          {message && !inWindow && <Notice kind={message.kind} text={message.text} />}
          <div className={styles.cardActions}>
            <button type="button" ref={newRef} {...buttonProps("secondary")} onClick={() => open({ kind: "new" }, "")}>
              {addLabel("card")}
            </button>
          </div>
          {part && part.kind !== "delete" && (
            <FormWindow
              title={part.kind === "new" ? "Add card" : "Rename card"}
              thing="card"
              formId={cardWindow.formId}
              dirty={cardWindow.dirty}
              busy={busy}
              onClose={close}
            >
            <form
              id={cardWindow.formId}
              aria-label={part.kind === "new" ? "New card form" : "Rename card form"}
              noValidate
              className={styles.cardForm}
              onSubmit={(event) => {
                event.preventDefault();
                void submit();
              }}
            >
              <label htmlFor="spending-card-name" style={labelStyle}>
                Card name
              </label>
              <input
                id="spending-card-name"
                ref={boxRef}
                type="text"
                style={inputStyle}
                value={text}
                onChange={(e) => setText(e.target.value)}
              />
              {part.kind === "new" && (
                <>
                  <label htmlFor="spending-card-currency" style={labelStyle}>
                    Currency
                  </label>
                  <select
                    id="spending-card-currency"
                    style={inputStyle}
                    value={currency}
                    onChange={(e) => setCurrency(e.target.value)}
                  >
                    {SUBSCRIPTION_CURRENCIES.map((code) => (
                      <option key={code} value={code}>
                        {code}
                      </option>
                    ))}
                  </select>
                </>
              )}
              {message && <Notice kind={message.kind} text={message.text} />}
            </form>
            </FormWindow>
          )}
          {part && part.kind === "delete" && (
            <div role="group" aria-label="Confirm card delete" className={styles.cardConfirm}>
              <p className={styles.note}>{cardDeleteQuestion(part.card.name)}</p>
              <div className={styles.cardActions}>
                <button type="button" {...buttonProps("secondary")} onClick={close}>
                  {LIST_MESSAGES.cancel}
                </button>
                <button type="button" {...buttonProps("secondary")} disabled={busy} onClick={() => void confirm(part.card)}>
                  Confirm delete card
                </button>
              </div>
            </div>
          )}
          <ul aria-label="All spending cards" className={styles.areaList}>
            <li className={styles.areaRow}>
              <span className={styles.areaName}>Cash</span>
            </li>
            {cards.map((card) => (
              <li key={card.id} className={styles.areaRow}>
                <span className={styles.areaName}>{card.name}</span>
                <span className={styles.cardCurrency}>{card.currency}</span>
                <span className={styles.cardActions}>
                  <button
                    type="button"
                    {...buttonProps("secondary")}
                    aria-label={`Rename card ${card.name}`}
                    data-label="Rename"
                    className={styles.cardButton}
                    onClick={() => open({ kind: "rename", card }, card.name)}
                  />
                  <button
                    type="button"
                    {...buttonProps("secondary")}
                    aria-label={`Delete card ${card.name}`}
                    data-label="Delete"
                    className={styles.cardButton}
                    onClick={() => open({ kind: "delete", card }, "")}
                  />
                </span>
              </li>
            ))}
          </ul>
          {cards.length === 0 && <p className={styles.note}>{CARD_MESSAGES.noCards}</p>}
        </>
      )}
    </div>
  );
}
