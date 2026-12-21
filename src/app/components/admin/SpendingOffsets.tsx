"use client";

import { useState } from "react";
import { addLabel } from "@/lib/admin/formWords";
import { LIST_MESSAGES } from "@/lib/admin/list";
import { parseMoneyText } from "@/lib/admin/moneyAmount";
import {
  CASH_SOURCE,
  spendingMonthReason,
  type Load,
  type Message,
  type SpendingCard,
} from "@/lib/admin/spending";
import {
  checkOffset,
  OFFSET_MESSAGES,
  offsetDeleteQuestion,
  offsetProblemMessage,
  offsetsOfMonth,
  type OffsetInput,
  type OffsetOutcome,
  type SpendingOffset,
} from "@/lib/admin/spendingOffsets";
import { amountText, type SubscriptionCurrency } from "@/lib/admin/subscriptions";
import { buttonProps, inputStyle, labelStyle, Notice } from "./formParts";
import FormWindow from "./FormWindow";
import { useFormWindow } from "./useFormWindow";
import MonthPicker from "./MonthPicker";
import styles from "./subscriptions.module.css";

type Values = { note: string; amount: string; source: string; month: string };

// The note, amount, source and month fields shared by the add form and a row's change form.
function Fields(props: {
  idBase: string;
  values: Values;
  cards: SpendingCard[];
  onValues(next: Values): void;
  monthOpensOn: string;
}): React.JSX.Element {
  const { idBase, values, cards } = props;
  return (
    <>
      <label htmlFor={`${idBase}-note`} style={labelStyle}>
        Note
      </label>
      <input
        id={`${idBase}-note`}
        type="text"
        style={inputStyle}
        value={values.note}
        onChange={(e) => props.onValues({ ...values, note: e.target.value })}
      />
      <label htmlFor={`${idBase}-amount`} style={labelStyle}>
        Amount
      </label>
      <input
        id={`${idBase}-amount`}
        type="text"
        inputMode="decimal"
        style={inputStyle}
        value={values.amount}
        onChange={(e) => props.onValues({ ...values, amount: e.target.value })}
      />
      <label htmlFor={`${idBase}-source`} style={labelStyle}>
        Paid on
      </label>
      <select
        id={`${idBase}-source`}
        style={inputStyle}
        value={values.source}
        onChange={(e) => props.onValues({ ...values, source: e.target.value })}
      >
        <option value={CASH_SOURCE}>Cash</option>
        {cards.map((card) => (
          <option key={card.id} value={card.id}>
            {card.name}
          </option>
        ))}
      </select>
      <MonthPicker
        id={`${idBase}-month`}
        label="Repayment month"
        dialogLabel="Choose a repayment month"
        value={values.month}
        onChange={(month) => props.onValues({ ...values, month })}
        disabled={false}
        error={undefined}
        errorId={`${idBase}-month-error`}
        reasonFor={spendingMonthReason}
        opensOn={() => props.monthOpensOn}
      />
    </>
  );
}

function toInput(values: Values): { ok: true; input: OffsetInput } | { ok: false; message: string } {
  const parsed = parseMoneyText(values.amount);
  const checked = checkOffset({
    note: values.note,
    amount: parsed === "bad" ? values.amount : parsed,
    source: values.source,
    month: values.month,
  });
  if (!checked.ok) return { ok: false, message: offsetProblemMessage(checked.problem) };
  const { note, amount, source, month } = checked.offset;
  return { ok: true, input: { note, amount, source, month } };
}

type Part = { kind: "add" } | { kind: "change"; offset: SpendingOffset } | { kind: "delete"; offset: SpendingOffset } | null;

export default function SpendingOffsets(props: {
  load: Load;
  offsets: SpendingOffset[];
  cards: SpendingCard[];
  month: string;
  cashCurrency: SubscriptionCurrency;
  busy: boolean;
  onAdd(input: OffsetInput): Promise<OffsetOutcome>;
  onChange(id: string, input: OffsetInput): Promise<OffsetOutcome>;
  onDelete(id: string): Promise<OffsetOutcome>;
  onRetry(): void;
}): React.JSX.Element {
  const { load, cards, month, busy } = props;
  const emptyValues = (): Values => ({ note: "", amount: "", source: CASH_SOURCE, month });
  const [draft, setDraft] = useState<Values>({ note: "", amount: "", source: CASH_SOURCE, month });
  const [seenMonth, setSeenMonth] = useState(month);
  const [edit, setEdit] = useState<Values>({ note: "", amount: "", source: CASH_SOURCE, month });
  const [part, setPart] = useState<Part>(null);
  const [message, setMessage] = useState<Message | null>(null);
  const addWindow = useFormWindow("repayment-form", {
    open: part?.kind === "add",
    dirty: draft.note !== "" || draft.amount !== "" || draft.source !== CASH_SOURCE || draft.month !== month,
  });
  const changeWindow = useFormWindow("repayment-change-form", {
    open: part?.kind === "change",
    dirty:
      part?.kind === "change" &&
      (edit.note !== part.offset.note ||
        edit.amount !== part.offset.amount.toFixed(2) ||
        edit.source !== part.offset.source ||
        edit.month !== part.offset.month),
  });

  // the form re-opens on the amounts' month whenever that month changes; what was typed is kept
  if (seenMonth !== month) {
    setSeenMonth(month);
    setDraft((prev) => ({ ...prev, month }));
  }

  // a card that was removed leaves the choice
  if (draft.source !== CASH_SOURCE && !cards.some((card) => card.id === draft.source)) {
    setDraft({ ...draft, source: CASH_SOURCE });
  }

  const known = new Map<string, { name: string; currency: SubscriptionCurrency }>([
    [CASH_SOURCE, { name: "Cash", currency: props.cashCurrency }],
    ...cards.map((card): [string, { name: string; currency: SubscriptionCurrency }] => [
      card.id,
      { name: card.name, currency: card.currency },
    ]),
  ]);
  const shown = offsetsOfMonth(props.offsets, month).filter((offset) => known.has(offset.source));

  async function add(): Promise<void> {
    const checked = toInput(draft);
    if (!checked.ok) {
      setMessage({ kind: "alert", text: checked.message });
      return;
    }
    const outcome = await props.onAdd(checked.input);
    if (outcome.ok) {
      setDraft((prev) => ({ ...prev, note: "", amount: "" }));
      setPart(null);
      setMessage({ kind: "status", text: OFFSET_MESSAGES.saved });
    } else {
      setMessage({ kind: "alert", text: outcome.message });
    }
  }

  async function saveChange(offset: SpendingOffset): Promise<void> {
    const checked = toInput(edit);
    if (!checked.ok) {
      setMessage({ kind: "alert", text: checked.message });
      return;
    }
    const outcome = await props.onChange(offset.id, checked.input);
    if (outcome.ok) {
      setPart(null);
      setMessage({ kind: "status", text: OFFSET_MESSAGES.saved });
    } else {
      if (outcome.gone) setPart(null);
      setMessage({ kind: "alert", text: outcome.message });
    }
  }

  async function confirmDelete(offset: SpendingOffset): Promise<void> {
    const outcome = await props.onDelete(offset.id);
    setPart(null);
    setMessage(
      outcome.ok ? { kind: "status", text: OFFSET_MESSAGES.deleted } : { kind: "alert", text: outcome.message },
    );
  }

  function openAdd(): void {
    setMessage(null);
    setDraft(emptyValues());
    setPart({ kind: "add" });
  }

  function openChange(offset: SpendingOffset): void {
    setMessage(null);
    setEdit({ note: offset.note, amount: offset.amount.toFixed(2), source: offset.source, month: offset.month });
    setPart({ kind: "change", offset });
  }

  return (
    <div role="group" aria-label="Repayments" className={styles.area}>
      <h4 className={styles.areaHeading}>Repayments</h4>
      {load === "loading" && <p className={styles.note}>{OFFSET_MESSAGES.loading}</p>}
      {load === "failed" && (
        <>
          <Notice kind="alert" text={OFFSET_MESSAGES.loadFailed} />
          <div className={styles.cardActions}>
            <button type="button" {...buttonProps("secondary")} onClick={props.onRetry}>
              {OFFSET_MESSAGES.retry}
            </button>
          </div>
        </>
      )}
      {load === "ready" && (
        <>
          {message && part?.kind !== "add" && part?.kind !== "change" && <Notice kind={message.kind} text={message.text} />}
          <div className={styles.cardActions}>
            <button type="button" {...buttonProps("secondary")} onClick={openAdd}>
              {addLabel("repayment")}
            </button>
          </div>
          {part?.kind === "add" && (
            <FormWindow
              title="Add repayment"
              thing="repayment"
              formId={addWindow.formId}
              dirty={addWindow.dirty}
              busy={busy}
              onClose={() => setPart(null)}
            >
              <form
                id={addWindow.formId}
                aria-label="New repayment form"
                noValidate
                className={styles.cardForm}
                onSubmit={(event) => {
                  event.preventDefault();
                  void add();
                }}
              >
                <Fields idBase="repayment-new" values={draft} cards={cards} onValues={setDraft} monthOpensOn={month} />
                {message && <Notice kind={message.kind} text={message.text} />}
              </form>
            </FormWindow>
          )}
          <ul aria-label="Repayments of the month" className={styles.areaList}>
            {shown.map((offset) => {
              const own = known.get(offset.source);
              return (
                <li key={offset.id} className={styles.areaRow}>
                  <span className={styles.areaName}>{offset.note}</span>
                  <span className={styles.cardCurrency}>{own?.name}</span>
                  <span className={styles.spendSaved}>
                    {amountText(own?.currency ?? props.cashCurrency, Math.round(offset.amount * 100))}
                  </span>
                  <span className={styles.cardActions}>
                    <button
                      type="button"
                      {...buttonProps("secondary")}
                      aria-label={`Change repayment ${offset.note}`}
                      data-label="Change"
                      className={styles.cardButton}
                      onClick={() => openChange(offset)}
                    />
                    <button
                      type="button"
                      {...buttonProps("secondary")}
                      aria-label={`Delete repayment ${offset.note}`}
                      data-label="Delete"
                      className={styles.cardButton}
                      onClick={() => {
                        setMessage(null);
                        setPart({ kind: "delete", offset });
                      }}
                    />
                  </span>
                  {part?.kind === "delete" && part.offset.id === offset.id && (
                    <div role="group" aria-label="Confirm repayment delete" className={styles.cardConfirm} style={{ flex: "1 1 100%" }}>
                      <p className={styles.note}>{offsetDeleteQuestion(offset.note)}</p>
                      <div className={styles.cardActions}>
                        <button type="button" {...buttonProps("secondary")} onClick={() => setPart(null)}>
                          {LIST_MESSAGES.cancel}
                        </button>
                        <button type="button" {...buttonProps("secondary")} disabled={busy} onClick={() => void confirmDelete(offset)}>
                          Confirm delete repayment
                        </button>
                      </div>
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
          {part?.kind === "change" && (
            <FormWindow
              title="Change repayment"
              thing="repayment"
              formId={changeWindow.formId}
              dirty={changeWindow.dirty}
              busy={busy}
              onClose={() => setPart(null)}
            >
              <form
                id={changeWindow.formId}
                aria-label="Change repayment form"
                noValidate
                className={styles.cardForm}
                onSubmit={(event) => {
                  event.preventDefault();
                  void saveChange(part.offset);
                }}
              >
                <Fields
                  idBase={`repayment-${part.offset.id}`}
                  values={edit}
                  cards={cards}
                  onValues={setEdit}
                  monthOpensOn={part.offset.month}
                />
                {message && <Notice kind={message.kind} text={message.text} />}
              </form>
            </FormWindow>
          )}
          {shown.length === 0 && <p className={styles.note}>{OFFSET_MESSAGES.empty}</p>}
        </>
      )}
    </div>
  );
}
