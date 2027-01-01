"use client";

import { useEffect, useRef, useState } from "react";
import {
  checkSubscription,
  MONTH_NAMES,
  parseDayText,
  parsePriceText,
  periodText,
  sortSubscriptions,
  SUBSCRIPTION_CURRENCIES,
  SUBSCRIPTION_MESSAGES,
  SUBSCRIPTION_PERIODS,
  subscriptionGoneMessage,
  subscriptionProblemMessage,
  type Subscription,
  type SubscriptionField,
  type SubscriptionProblem,
} from "@/lib/admin/subscriptions";
import {
  createHttpSubscriptionsStore,
  SubscriptionGone,
  SubscriptionRejected,
  type SubscriptionsStore,
} from "@/lib/admin/subscriptionsClient";
import {
  buttonProps,
  fieldProps,
  FieldError,
  inputStyle,
  labelStyle,
  Notice,
} from "./formParts";
import { readSingaporeToday } from "@/lib/admin/subscriptionClock";
import { tagOfSubscription } from "@/lib/admin/subscriptionTags";
import {
  PAYMENT_TEXTS,
  payerAfterCurrency,
  paymentLineText,
  paymentOf,
} from "@/lib/admin/subscriptionPayment";
import SubscriptionsToolbar from "./SubscriptionsToolbar";
import FormWindow from "./FormWindow";
import SubscriptionEntry from "./SubscriptionEntry";
import SubscriptionPaymentChoice from "./SubscriptionPaymentChoice";
import { useSubscriptionPayments, type SubscriptionPaymentStore } from "./useSubscriptionPayments";
import SubscriptionTotals from "./SubscriptionTotals";
import SubscriptionTagManager, { type Part as TagPart } from "./SubscriptionTagManager";
import SubscriptionTagFilter, { SubscriptionFilterStatus } from "./SubscriptionTagFilter";
import {
  ALL_SUBSCRIPTIONS,
  effectiveChoice,
  filterActive,
  filterSubscriptions,
  type SubscriptionFilterChoice,
} from "@/lib/admin/subscriptionFilter";
import { useSubscriptionTags, type SubscriptionTagsStore } from "./useSubscriptionTags";
import { useSubscriptionIncome, type SubscriptionIncomeStore } from "./useSubscriptionIncome";
import SpendingArea from "./SpendingArea";
import type { SpendingStore } from "./useSpending";
import { plainIncomeOf } from "@/lib/admin/spendingFigures";
import SubscriptionIncome from "./SubscriptionIncome";
import SubscriptionBudget from "./SubscriptionBudget";
import { BUDGET_FAILED, buildBudget } from "@/lib/admin/subscriptionBudget";
import styles from "./subscriptions.module.css";

type Notice_ = { kind: "status" | "alert"; text: string };
type Errors = Partial<Record<SubscriptionField, string>>;

function fieldOf(problem: SubscriptionProblem): SubscriptionField {
  return problem.split("-")[0] as SubscriptionField;
}

export default function SubscriptionsSection(props: {
  store?: SubscriptionsStore;
  readToday?: () => Promise<string | null>;
  tagStore?: SubscriptionTagsStore;
  incomeStore?: SubscriptionIncomeStore;
  spendingStore?: SpendingStore;
  paymentStore?: SubscriptionPaymentStore;
}): React.JSX.Element {
  const tags = useSubscriptionTags(props.tagStore);
  const income = useSubscriptionIncome(props.incomeStore);
  const payments = useSubscriptionPayments(props.paymentStore);
  const [store] = useState<SubscriptionsStore>(
    () => props.store ?? createHttpSubscriptionsStore(),
  );
  const [loadState, setLoadState] = useState<"loading" | "failed" | "ready">(
    "loading",
  );
  const [today, setToday] = useState<string | null>(null);
  const [readToday] = useState(() => props.readToday ?? readSingaporeToday);
  const [list, setList] = useState<Subscription[]>([]);
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [price, setPrice] = useState("");
  const [currency, setCurrency] = useState("SGD");
  const [period, setPeriod] = useState("monthly");
  const [day, setDay] = useState("");
  const [month, setMonth] = useState("");
  const [payment, setPayment] = useState<string | null>(null);
  const [initial, setInitial] = useState({
    name: "",
    price: "",
    currency: "SGD",
    period: "monthly",
    day: "",
    month: "",
  });
  const [errors, setErrors] = useState<Errors>({});
  const [saveFailed, setSaveFailed] = useState(false);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<Notice_ | null>(null);
  const [editing, setEditing] = useState<{ id: string; name: string } | null>(
    null,
  );
  const [confirmingId, setConfirmingId] = useState<string | null>(null);
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [deleteFailed, setDeleteFailed] = useState(false);
  const [choice, setChoice] = useState<SubscriptionFilterChoice>(ALL_SUBSCRIPTIONS);
  const [incomeOpen, setIncomeOpen] = useState(false);
  const [tagPart, setTagPart] = useState<TagPart>(null);
  const [incomeButton, setIncomeButton] = useState<HTMLButtonElement | null>(null);
  const [tagButton, setTagButton] = useState<HTMLButtonElement | null>(null);
  const busy = useRef(false);
  const deleting = useRef(false);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const nameRef = useRef<HTMLInputElement>(null);
  const [focusName, setFocusName] = useState(0);

  useEffect(() => {
    if (focusName > 0) nameRef.current?.focus();
  }, [focusName]);

  useEffect(() => {
    let live = true;
    store
      .list()
      .then((items) => {
        if (!live) return;
        setList(sortSubscriptions(items));
        setLoadState("ready");
      })
      .catch(() => {
        if (live) setLoadState("failed");
      });
    return () => {
      live = false;
    };
  }, [store]);

  useEffect(() => {
    let live = true;
    readToday()
      .then((day) => {
        if (live) setToday(day);
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [readToday]);

  const shownPayment =
    payment ??
    (editing && payments.load === "ready"
      ? (paymentOf(editing.id, payments.payments) ?? "")
      : "");

  function openForm(): void {
    setName("");
    setPrice("");
    setCurrency("SGD");
    setPeriod("monthly");
    setDay("");
    setMonth("");
    setPayment(null);
    setInitial({ name: "", price: "", currency: "SGD", period: "monthly", day: "", month: "" });
    setErrors({});
    setSaveFailed(false);
    setNotice(null);
    setEditing(null);
    setConfirmingId(null);
    setDeleteFailed(false);
    setOpen(true);
  }

  function openEdit(item: Subscription): void {
    setName(item.name);
    setPrice(item.price.toFixed(2));
    setCurrency(item.currency);
    setPeriod(item.period);
    setDay(String(item.day));
    setMonth(item.month === null ? "" : String(item.month));
    setPayment(null);
    setInitial({
      name: item.name,
      price: item.price.toFixed(2),
      currency: item.currency,
      period: item.period,
      day: String(item.day),
      month: item.month === null ? "" : String(item.month),
    });
    setErrors({});
    setSaveFailed(false);
    setNotice(null);
    setConfirmingId(null);
    setDeleteFailed(false);
    setEditing({ id: item.id, name: item.name });
    setOpen(true);
    setFocusName((n) => n + 1);
  }

  function askDelete(id: string): void {
    setNotice(null);
    setSaveFailed(false);
    setDeleteFailed(false);
    setConfirmingId(id);
  }

  function cancelDelete(): void {
    setConfirmingId(null);
    setDeleteFailed(false);
  }

  function reread(): void {
    store
      .list()
      .then((items) => setList(sortSubscriptions(items)))
      .catch(() => undefined);
  }

  function gone(id: string, storedName: string): void {
    setList((current) => current.filter((item) => item.id !== id));
    setOpen(false);
    setEditing(null);
    setConfirmingId(null);
    setDeleteFailed(false);
    setSaveFailed(false);
    setNotice({ kind: "alert", text: subscriptionGoneMessage(storedName) });
    reread();
    headingRef.current?.focus();
  }

  async function confirmDelete(item: Subscription): Promise<void> {
    if (deleting.current) return;
    deleting.current = true;
    setDeleteBusy(true);
    setDeleteFailed(false);
    try {
      await store.remove(item.id);
      setList((current) => current.filter((entry) => entry.id !== item.id));
      setConfirmingId(null);
      setNotice({ kind: "status", text: SUBSCRIPTION_MESSAGES.deleted });
      headingRef.current?.focus();
    } catch (error) {
      if (error instanceof SubscriptionGone) gone(item.id, item.name);
      else setDeleteFailed(true);
    } finally {
      deleting.current = false;
      setDeleteBusy(false);
    }
  }

  async function submit(): Promise<void> {
    if (busy.current) return;
    const parsedPrice = parsePriceText(price);
    const input = {
      name,
      price: parsedPrice === "bad" ? null : parsedPrice,
      currency,
      period,
      day: parseDayText(day),
      month: period === "yearly" && month !== "" ? Number(month) : null,
    };
    const checked = checkSubscription(input);
    const next: Errors = {};
    if (!checked.ok) {
      for (const [field, problem] of Object.entries(checked.problems) as [
        SubscriptionField,
        SubscriptionProblem,
      ][]) {
        next[field] = subscriptionProblemMessage(problem);
      }
    }
    if (parsedPrice === "bad")
      next.price = SUBSCRIPTION_MESSAGES.priceNotNumber;
    setSaveFailed(false);
    if (!checked.ok || parsedPrice === "bad") {
      setErrors(next);
      return;
    }
    setErrors({});
    busy.current = true;
    setSaving(true);
    let paymentFailed = false;
    async function savePayment(savedId: string): Promise<void> {
      if (payments.load !== "ready" || payment === null) return;
      const stored = paymentOf(savedId, payments.payments) ?? "";
      if (payment === stored) return;
      const result = await payments.setPayment(savedId, payment === "" ? null : payment);
      if (!result.ok) paymentFailed = true;
    }
    try {
      if (editing) {
        const saved = await store.change(editing.id, checked.values);
        setList((current) =>
          sortSubscriptions(
            current.map((item) => (item.id === saved.id ? saved : item)),
          ),
        );
        await savePayment(saved.id);
        setNotice(
          paymentFailed
            ? { kind: "alert", text: PAYMENT_TEXTS.saveFailed }
            : { kind: "status", text: SUBSCRIPTION_MESSAGES.saved },
        );
        setEditing(null);
      } else {
        const saved = await store.add(checked.values);
        setList((current) => sortSubscriptions([...current, saved]));
        await savePayment(saved.id);
        setNotice(
          paymentFailed
            ? { kind: "alert", text: PAYMENT_TEXTS.saveFailed }
            : { kind: "status", text: SUBSCRIPTION_MESSAGES.added },
        );
      }
      setOpen(false);
    } catch (error) {
      if (error instanceof SubscriptionGone && editing) {
        gone(editing.id, editing.name);
      } else if (error instanceof SubscriptionRejected) {
        setErrors({
          [fieldOf(error.problem)]: subscriptionProblemMessage(error.problem),
        });
      } else {
        setSaveFailed(true);
      }
    } finally {
      busy.current = false;
      setSaving(false);
    }
  }

  if (loadState === "loading")
    return <Notice kind="status" text={SUBSCRIPTION_MESSAGES.loading} />;
  if (loadState === "failed") {
    return (
      <div className={styles.section}>
        <h2 className={styles.heading}>Subscriptions</h2>
        <Notice kind="alert" text={SUBSCRIPTION_MESSAGES.loadFailed} />
        <SubscriptionBudget budget={BUDGET_FAILED} />
      </div>
    );
  }

  function field(
    key: SubscriptionField,
    label: string,
    control: (
      id: string,
      props: ReturnType<typeof fieldProps>,
    ) => React.JSX.Element,
  ): React.JSX.Element {
    const id = `subscription-${key}`;
    const errorId = `${id}-error`;
    return (
      <div className={styles.field}>
        <label htmlFor={id} className={styles.label} style={labelStyle}>
          {label}
        </label>
        <FieldError id={errorId} text={errors[key]} />
        {control(id, fieldProps(errorId, errors[key]))}
      </div>
    );
  }

  const dirty =
    name !== initial.name ||
    price !== initial.price ||
    currency !== initial.currency ||
    period !== initial.period ||
    day !== initial.day ||
    month !== initial.month ||
    payment !== null;

  function closeWindow(): void {
    setOpen(false);
    setEditing(null);
    setSaveFailed(false);
    setErrors({});
  }

  const plainIncome = plainIncomeOf(income.load);

  const effective = effectiveChoice(choice, tags.tags, tags.load === "ready");
  const shownList = filterSubscriptions(list, effective, tags.tags, tags.links);

  const budget = buildBudget({
    subscriptions: list,
    tags: tags.load === "ready" ? tags.tags : null,
    links: tags.links,
    income: plainIncome ?? { state: "failed" },
  });

  return (
    <section aria-label="Subscriptions section" className={styles.section}>
      <h2 className={styles.heading} ref={headingRef} tabIndex={-1}>
        Subscriptions
      </h2>
      <SubscriptionsToolbar
        onAddSubscription={openForm}
        income={
          income.load.state === "loading" || income.load.state === "failed"
            ? null
            : {
                label: income.load.state === "set" ? "Change income" : "Set income",
                onOpen: () => setIncomeOpen(true),
                capture: setIncomeButton,
              }
        }
        onAddTag={tags.load !== "failed" ? () => setTagPart({ kind: "new" }) : null}
        captureTag={setTagButton}
        filter={
          tags.load === "ready" && tags.tags.length > 0 ? (
            <SubscriptionTagFilter tags={tags.tags} choice={effective} onChoose={setChoice} />
          ) : null
        }
      />
      <SubscriptionFilterStatus choice={effective} shown={shownList.length} total={list.length} />
      {notice && !open && <Notice kind={notice.kind} text={notice.text} />}
      {payments.load === "failed" && (
        <div role="group" aria-label="Payments" className={styles.field}>
          <Notice kind="alert" text={PAYMENT_TEXTS.loadFailed} />
          <div className={styles.actions}>
            <button type="button" {...buttonProps("secondary")} onClick={payments.retry}>
              Try again
            </button>
          </div>
        </div>
      )}
      {open && (
        <FormWindow
          title={editing ? "Edit subscription" : "Add subscription"}
          thing="subscription"
          formId="subscription-form"
          dirty={dirty}
          busy={saving}
          onClose={closeWindow}
        >
        {({ formId }) => (
        <form
          id={formId}
          aria-label={editing ? "Edit subscription" : "Add subscription form"}
          noValidate
          className={styles.form}
          onSubmit={(event) => {
            event.preventDefault();
            void submit();
          }}
        >
          {field("name", "Name", (id, p) => (
            <input
              id={id}
              ref={nameRef}
              type="text"
              style={inputStyle}
              value={name}
              onChange={(e) => setName(e.target.value)}
              {...p}
            />
          ))}
          {field("price", "Price", (id, p) => (
            <input
              id={id}
              type="text"
              inputMode="decimal"
              style={inputStyle}
              value={price}
              onChange={(e) => setPrice(e.target.value)}
              {...p}
            />
          ))}
          {field("currency", "Currency", (id, p) => (
            <select
              id={id}
              style={inputStyle}
              value={currency}
              onChange={(e) => {
                setCurrency(e.target.value);
                setPayment(payerAfterCurrency(shownPayment === "" ? null : shownPayment, payments.cards, e.target.value) ?? "");
              }}
              {...p}
            >
              {SUBSCRIPTION_CURRENCIES.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          ))}
          {field("period", "Billing period", (id, p) => (
            <select
              id={id}
              style={inputStyle}
              value={period}
              onChange={(e) => setPeriod(e.target.value)}
              {...p}
            >
              {SUBSCRIPTION_PERIODS.map((v) => (
                <option key={v} value={v}>
                  {periodText(v)}
                </option>
              ))}
            </select>
          ))}
          {field("day", "Renewal day", (id, p) => (
            <input
              id={id}
              type="text"
              inputMode="numeric"
              style={inputStyle}
              value={day}
              onChange={(e) => setDay(e.target.value)}
              {...p}
            />
          ))}
          {period === "yearly" &&
            field("month", "Renewal month", (id, p) => (
              <select
                id={id}
                style={inputStyle}
                value={month}
                onChange={(e) => setMonth(e.target.value)}
                {...p}
              >
                <option value="">Choose a month</option>
                {MONTH_NAMES.map((m, index) => (
                  <option key={m} value={String(index + 1)}>
                    {m}
                  </option>
                ))}
              </select>
            ))}
          <SubscriptionPaymentChoice
            currency={currency}
            cards={payments.cards}
            value={shownPayment}
            load={payments.load}
            onChange={setPayment}
          />
          {saveFailed && (
            <Notice kind="alert" text={SUBSCRIPTION_MESSAGES.saveFailed} />
          )}
        </form>
        )}
        </FormWindow>
      )}
      {list.length === 0 ? (
        <p className={styles.note}>{SUBSCRIPTION_MESSAGES.empty}</p>
      ) : null}
      <SubscriptionTotals list={list} />
      {!(filterActive(effective) && shownList.length === 0) && (
        <ul aria-label="Subscriptions" className={styles.list}>
          {shownList.map((item) => (
            <SubscriptionEntry
              key={item.id}
              item={item}
              confirming={confirmingId === item.id}
              busy={deleteBusy}
              failed={deleteFailed && confirmingId === item.id}
              today={today}
              payment={
                payments.load === "ready"
                  ? paymentLineText(paymentOf(item.id, payments.payments), payments.cards)
                  : null
              }
              tagging={
                tags.load === "ready"
                  ? {
                      tags: tags.tags,
                      current: tagOfSubscription(item.id, tags.tags, tags.links),
                      busy: tags.busy,
                      onChoose: (tagId) => tags.setTag(item.id, tagId, item.name),
                    }
                  : null
              }
              onEdit={() => openEdit(item)}
              onAskDelete={() => askDelete(item.id)}
              onCancelDelete={cancelDelete}
              onConfirmDelete={() => void confirmDelete(item)}
            />
          ))}
        </ul>
      )}
      {tags.load !== "loading" && income.load.state !== "loading" && (
        <SubscriptionBudget budget={budget} />
      )}
      <SpendingArea
        subscriptions={list}
        today={today}
        income={plainIncome}
        spendingStore={props.spendingStore}
        onCardsChange={payments.reload}
        payments={payments.load === "ready" ? payments.payments : null}
        paymentsFailed={payments.load === "failed"}
      />
      <SubscriptionIncome
        load={income.load}
        busy={income.busy}
        onSave={income.save}
        open={incomeOpen}
        onOpenChange={(next) => {
          setIncomeOpen(next);
          if (!next) incomeButton?.focus();
        }}
      />
      <SubscriptionTagManager
        load={tags.load}
        tags={tags.tags}
        busy={tags.busy}
        onCreate={tags.add}
        onRename={tags.rename}
        onDelete={tags.remove}
        part={tagPart}
        onPartChange={(next) => {
          setTagPart(next);
          if (!next) tagButton?.focus();
        }}
      />
    </section>
  );
}
