import {
  SUBSCRIPTION_CURRENCIES,
  type Subscription,
  type SubscriptionCurrency,
} from "./subscriptions";

export type CurrencyTotal = { currency: SubscriptionCurrency; text: string };

export function monthlyCents(
  plans: readonly Pick<Subscription, "price" | "period">[],
): number {
  let twelfths = 0;
  for (const plan of plans) {
    const cents = Math.round(plan.price * 100);
    twelfths += plan.period === "monthly" ? 12 * cents : cents;
  }
  return Math.floor((twelfths + 6) / 12);
}

/** What a subscription charges in one month ("YYYY-MM"): a monthly price every month, a yearly price whole in its renewal month. */
export function chargeCents(
  plan: Pick<Subscription, "price" | "period" | "month">,
  month: string,
): number {
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) return 0;
  const cents = Math.round(plan.price * 100);
  if (plan.period === "monthly") return cents;
  return plan.month !== null && plan.month === Number(month.slice(5, 7)) ? cents : 0;
}

export function monthlyTotals(
  list: readonly Pick<Subscription, "price" | "currency" | "period">[],
): CurrencyTotal[] {
  const totals: CurrencyTotal[] = [];
  for (const currency of SUBSCRIPTION_CURRENCIES) {
    const plans = list.filter((item) => item.currency === currency);
    if (plans.length === 0) continue;
    const shownCents = monthlyCents(plans);
    const text =
      currency +
      " " +
      Math.floor(shownCents / 100) +
      "." +
      String(shownCents % 100).padStart(2, "0");
    totals.push({ currency, text });
  }
  return totals;
}
