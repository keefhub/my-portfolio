"use client";

import { useEffect, useRef, useState } from "react";
import { LIST_MESSAGES } from "@/lib/admin/list";
import {
  checkSubscription,
  MONTH_NAMES,
  parseDayText,
  parsePriceText,
  periodText,
  priceText,
  renewalText,
  sortSubscriptions,
  SUBSCRIPTION_CURRENCIES,
  SUBSCRIPTION_MESSAGES,
  SUBSCRIPTION_PERIODS,
  subscriptionProblemMessage,
  type Subscription,
  type SubscriptionField,
  type SubscriptionProblem,
} from "@/lib/admin/subscriptions";
import {
  createHttpSubscriptionsStore,
  SubscriptionRejected,
  type SubscriptionsStore,
} from "@/lib/admin/subscriptionsClient";
import { buttonStyle, fieldProps, FieldError, inputStyle, labelStyle, Notice } from "./formParts";
import styles from "./subscriptions.module.css";

type Errors = Partial<Record<SubscriptionField, string>>;

function fieldOf(problem: SubscriptionProblem): SubscriptionField {
  return problem.split("-")[0] as SubscriptionField;
}

export default function SubscriptionsSection(props: { store?: SubscriptionsStore }): React.JSX.Element {
  const [store] = useState<SubscriptionsStore>(() => props.store ?? createHttpSubscriptionsStore());
  const [loadState, setLoadState] = useState<"loading" | "failed" | "ready">("loading");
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
  const [added, setAdded] = useState(false);
  const busy = useRef(false);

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

  function openForm(): void {
    setName("");
    setPrice("");
    setCurrency("SGD");
    setPeriod("monthly");
    setDay("");
    setMonth("");
    setErrors({});
    setSaveFailed(false);
    setAdded(false);
    setOpen(true);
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
      for (const [field, problem] of Object.entries(checked.problems) as [SubscriptionField, SubscriptionProblem][]) {
        next[field] = subscriptionProblemMessage(problem);
      }
    }
    if (parsedPrice === "bad") next.price = SUBSCRIPTION_MESSAGES.priceNotNumber;
    setSaveFailed(false);
    if (!checked.ok || parsedPrice === "bad") {
      setErrors(next);
      return;
    }
    setErrors({});
    busy.current = true;
    setSaving(true);
    try {
      const saved = await store.add(checked.values);
      setList((current) => sortSubscriptions([...current, saved]));
      setOpen(false);
      setAdded(true);
    } catch (error) {
      if (error instanceof SubscriptionRejected) {
        setErrors({ [fieldOf(error.problem)]: subscriptionProblemMessage(error.problem) });
      } else {
        setSaveFailed(true);
      }
    } finally {
      busy.current = false;
      setSaving(false);
    }
  }

  if (loadState === "loading") return <Notice kind="status" text={SUBSCRIPTION_MESSAGES.loading} />;
  if (loadState === "failed") {
    return (
      <div className={styles.section}>
        <h2 className={styles.heading}>Subscriptions</h2>
        <Notice kind="alert" text={SUBSCRIPTION_MESSAGES.loadFailed} />
      </div>
    );
  }

  function field(
    key: SubscriptionField,
    label: string,
    control: (id: string, props: ReturnType<typeof fieldProps>) => React.JSX.Element,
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

  return (
    <section aria-label="Subscriptions section" className={styles.section}>
      <h2 className={styles.heading}>Subscriptions</h2>
      {!open && (
        <div className={styles.toolbar}>
          <button type="button" style={buttonStyle} onClick={openForm}>
            Add subscription
          </button>
        </div>
      )}
      {added && !open && <Notice kind="status" text={SUBSCRIPTION_MESSAGES.added} />}
      {open && (
        <form
          noValidate
          className={styles.form}
          onSubmit={(event) => {
            event.preventDefault();
            void submit();
          }}
        >
          {field("name", "Name", (id, p) => (
            <input id={id} type="text" style={inputStyle} value={name} onChange={(e) => setName(e.target.value)} {...p} />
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
            <select id={id} style={inputStyle} value={currency} onChange={(e) => setCurrency(e.target.value)} {...p}>
              {SUBSCRIPTION_CURRENCIES.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          ))}
          {field("period", "Billing period", (id, p) => (
            <select id={id} style={inputStyle} value={period} onChange={(e) => setPeriod(e.target.value)} {...p}>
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
              <select id={id} style={inputStyle} value={month} onChange={(e) => setMonth(e.target.value)} {...p}>
                <option value="">Choose a month</option>
                {MONTH_NAMES.map((m, index) => (
                  <option key={m} value={String(index + 1)}>
                    {m}
                  </option>
                ))}
              </select>
            ))}
          {saveFailed && <Notice kind="alert" text={SUBSCRIPTION_MESSAGES.saveFailed} />}
          <div className={styles.actions}>
            <button type="submit" style={buttonStyle} disabled={saving}>
              Save
            </button>
            <button type="button" style={buttonStyle} onClick={() => setOpen(false)}>
              {LIST_MESSAGES.cancel}
            </button>
          </div>
        </form>
      )}
      {list.length === 0 ? (
        <p className={styles.note}>{SUBSCRIPTION_MESSAGES.empty}</p>
      ) : null}
      {(
        <ul aria-label="Subscriptions" className={styles.list}>
          {list.map((item) => (
            <li key={item.id} className={styles.entry}>
              <h3 className={styles.entryName}>{item.name}</h3>
              <p className={styles.entryText}>{priceText(item)}</p>
              <p className={styles.entryText}>{periodText(item.period)}</p>
              <p className={styles.entryText}>{renewalText(item)}</p>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
