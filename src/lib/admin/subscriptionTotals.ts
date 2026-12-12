import {
  SUBSCRIPTION_CURRENCIES,
  type Subscription,
  type SubscriptionCurrency,
} from "./subscriptions";

export type CurrencyTotal = { currency: SubscriptionCurrency; text: string };

export function monthlyTotals(
  list: readonly Pick<Subscription, "price" | "currency" | "period">[],
): CurrencyTotal[] {
  const totals: CurrencyTotal[] = [];
  for (const currency of SUBSCRIPTION_CURRENCIES) {
    const plans = list.filter((item) => item.currency === currency);
    if (plans.length === 0) continue;
    let twelfths = 0;
    for (const plan of plans) {
      const cents = Math.round(plan.price * 100);
      twelfths += plan.period === "monthly" ? 12 * cents : cents;
    }
    const shownCents = Math.floor((twelfths + 6) / 12);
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
