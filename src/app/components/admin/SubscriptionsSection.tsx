"use client";

import { useEffect, useRef, useState } from "react";
import { LIST_MESSAGES } from "@/lib/admin/list";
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
  buttonStyle,
  fieldProps,
  FieldError,
  inputStyle,
  labelStyle,
  Notice,
} from "./formParts";
import { readSingaporeToday } from "@/lib/admin/subscriptionClock";
import { tagOfSubscription } from "@/lib/admin/subscriptionTags";
import SubscriptionEntry from "./SubscriptionEntry";
import SubscriptionTotals from "./SubscriptionTotals";
import SubscriptionTagManager from "./SubscriptionTagManager";
import SubscriptionTagFilter from "./SubscriptionTagFilter";
import {
  ALL_SUBSCRIPTIONS,
  effectiveChoice,
  filterActive,
  filterSubscriptions,
  type SubscriptionFilterChoice,
} from "@/lib/admin/subscriptionFilter";
import { useSubscriptionTags, type SubscriptionTagsStore } from "./useSubscriptionTags";
import { useSubscriptionIncome, type SubscriptionIncomeStore } from "./useSubscriptionIncome";
import SpendingCards from "./SpendingCards";
import MonthlySpending from "./MonthlySpending";
import { useSpending, type SpendingStore } from "./useSpending";
import { cashCurrency, currentSpendingMonth } from "@/lib/admin/spending";
import MonthlyBudget from "./MonthlyBudget";
import YearlySpending from "./YearlySpending";
import { buildMonthPie, buildYearBars, type PlainIncome } from "@/lib/admin/spendingFigures";
import { incomeCents } from "@/lib/admin/subscriptionIncome";
import SubscriptionIncome from "./SubscriptionIncome";
import SubscriptionBudget from "./SubscriptionBudget";
import { BUDGET_FAILED, buildBudget, incomeStateOf } from "@/lib/admin/subscriptionBudget";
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
}): React.JSX.Element {
  const tags = useSubscriptionTags(props.tagStore);
  const income = useSubscriptionIncome(props.incomeStore);
  const [store] = useState<SubscriptionsStore>(
    () => props.store ?? createHttpSubscriptionsStore(),
  );
  const [loadState, setLoadState] = useState<"loading" | "failed" | "ready">(
    "loading",
  );
  const [today, setToday] = useState<string | null>(null);
  const [readToday] = useState(() => props.readToday ?? readSingaporeToday);
  const [chosenMonth, setChosenMonth] = useState<string | null>(null);
  const spendingMonth = chosenMonth ?? currentSpendingMonth(today);
  const [pieMonth, setPieMonth] = useState<string | null>(null);
  const budgetMonth = pieMonth ?? currentSpendingMonth(today);
  const entryYear = Number(spendingMonth.slice(0, 4));
  const budgetYear = Number(budgetMonth.slice(0, 4));
  const [chartYear, setChartYear] = useState<number | null>(null);
  const barsYear = chartYear ?? Number(currentSpendingMonth(today).slice(0, 4));
  const spending = useSpending(
    props.spendingStore,
    Array.from(new Set([entryYear, budgetYear, barsYear])),
    [spendingMonth, budgetMonth, barsYear],
  );
  const [list, setList] = useState<Subscription[]>([]);
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [price, setPrice] = useState("");
  const [currency, setCurrency] = useState("SGD");
  const [period, setPeriod] = useState("monthly");
  const [day, setDay] = useState("");
  const [month, setMonth] = useState("");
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

  function openForm(): void {
    setName("");
    setPrice("");
    setCurrency("SGD");
    setPeriod("monthly");
    setDay("");
    setMonth("");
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
    try {
      if (editing) {
        const saved = await store.change(editing.id, checked.values);
        setList((current) =>
          sortSubscriptions(
            current.map((item) => (item.id === saved.id ? saved : item)),
          ),
        );
        setNotice({ kind: "status", text: SUBSCRIPTION_MESSAGES.saved });
        setEditing(null);
      } else {
        const saved = await store.add(checked.values);
        setList((current) => sortSubscriptions([...current, saved]));
        setNotice({ kind: "status", text: SUBSCRIPTION_MESSAGES.added });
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

  const year = spending.amountsOf(Number(spendingMonth.slice(0, 4)));
  const spendingLoad =
    spending.load === "failed" || year.load === "failed"
      ? "failed"
      : spending.load === "loading" || year.load === "loading"
        ? "loading"
        : "ready";

  const budgetYearState = spending.amountsOf(budgetYear);
  const pieLoad =
    spending.load === "failed" || budgetYearState.load === "failed"
      ? "failed"
      : spending.load === "loading" || budgetYearState.load === "loading"
        ? "loading"
        : "ready";
  const plainIncome: PlainIncome =
    income.load.state === "set"
      ? {
          state: "set",
          cents: incomeCents(income.load.income),
          currency: income.load.income.currency,
        }
      : income.load.state === "not-set"
        ? { state: "not-set" }
        : { state: "failed" };
  const monthPie = buildMonthPie({
    subscriptions: list,
    income: plainIncome,
    cards: pieLoad === "failed" ? null : spending.cards,
    amounts: pieLoad === "failed" ? null : budgetYearState.amounts,
    month: budgetMonth,
  });

  const barsYearState = spending.amountsOf(barsYear);
  const barsLoad =
    spending.load === "failed" || barsYearState.load === "failed"
      ? "failed"
      : spending.load === "loading" || barsYearState.load === "loading"
        ? "loading"
        : "ready";
  const yearBars = buildYearBars({
    subscriptions: list,
    income: plainIncome,
    cards: barsLoad === "failed" ? null : spending.cards,
    amounts: barsLoad === "failed" ? null : barsYearState.amounts,
    year: barsYear,
  });

  const effective = effectiveChoice(choice, tags.tags, tags.load === "ready");
  const shownList = filterSubscriptions(list, effective, tags.tags, tags.links);

  const budget = buildBudget({
    subscriptions: list,
    tags: tags.load === "ready" ? tags.tags : null,
    links: tags.links,
    income: incomeStateOf(income.load),
  });

  return (
    <section aria-label="Subscriptions section" className={styles.section}>
      <h2 className={styles.heading} ref={headingRef} tabIndex={-1}>
        Subscriptions
      </h2>
      {!open && (
        <div className={styles.toolbar}>
          <button type="button" style={buttonStyle} onClick={openForm}>
            Add subscription
          </button>
        </div>
      )}
      {notice && !open && <Notice kind={notice.kind} text={notice.text} />}
      {open && (
        <form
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
              onChange={(e) => setCurrency(e.target.value)}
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
          {saveFailed && (
            <Notice kind="alert" text={SUBSCRIPTION_MESSAGES.saveFailed} />
          )}
          <div className={styles.actions}>
            <button type="submit" style={buttonStyle} disabled={saving}>
              Save
            </button>
            <button
              type="button"
              style={buttonStyle}
              onClick={() => {
                setOpen(false);
                setEditing(null);
                setSaveFailed(false);
              }}
            >
              {LIST_MESSAGES.cancel}
            </button>
          </div>
        </form>
      )}
      {list.length === 0 ? (
        <p className={styles.note}>{SUBSCRIPTION_MESSAGES.empty}</p>
      ) : null}
      <SubscriptionTotals list={list} />
      <SubscriptionIncome load={income.load} busy={income.busy} onSave={income.save} />
      {tags.load !== "loading" && income.load.state !== "loading" && (
        <SubscriptionBudget budget={budget} />
      )}
      <SubscriptionTagManager
        load={tags.load}
        tags={tags.tags}
        busy={tags.busy}
        onCreate={tags.add}
        onRename={tags.rename}
        onDelete={tags.remove}
      />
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
        amounts={year.amounts}
        month={spendingMonth}
        cashCurrency={cashCurrency(income.load.state === "set" ? income.load.income : null)}
        busy={spending.busy}
        onMonthChange={setChosenMonth}
        onSave={spending.saveAmount}
      />
      {income.load.state !== "loading" && (
        <MonthlyBudget
          load={pieLoad}
          month={budgetMonth}
          onMonthChange={setPieMonth}
          pie={monthPie}
        />
      )}
      {income.load.state !== "loading" && (
        <YearlySpending
          load={barsLoad}
          year={barsYear}
          onYearChange={setChartYear}
          bars={yearBars}
        />
      )}
      {tags.load === "ready" && tags.tags.length > 0 && (
        <SubscriptionTagFilter
          tags={tags.tags}
          choice={effective}
          shown={shownList.length}
          total={list.length}
          onChoose={setChoice}
        />
      )}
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
    </section>
  );
}
