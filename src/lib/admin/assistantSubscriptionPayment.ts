import { SUBSCRIPTION_CURRENCIES } from "./subscriptions";
import { PAYMENT_TEXTS, matchPayer } from "./subscriptionPayment";
import type { PayerCard } from "./subscriptionPayment";
import { CASH_SOURCE } from "./spending";
import { joinWith } from "./assistantText";
import { missingQuestion } from "./assistantQuestion";
import { resolveNamedItem } from "./assistantSectionKit";
import type { ResolveResult } from "./assistantSectionKit";

// The payment job of the subscriptions section of the assistant: dropping a blank payment, reading the payers only when a
// payment was named, matching the typed words against them and asking the one question when they match no single payer.
// Client-safe: it reads only through the loader it is handed.

type Stored = { name: string; currency: string | null } | null;

function question(values: Record<string, unknown>, stored: Stored, payers: readonly PayerCard[]): string {
  const currency = typeof values.currency === "string" && values.currency.trim() !== "" ? values.currency.trim().toUpperCase() : (stored?.currency ?? null);
  const known = currency !== null && (SUBSCRIPTION_CURRENCIES as readonly string[]).includes(currency);
  const cards = known ? payers.filter((card) => card.currency === currency) : payers;
  const typedName = typeof values.name === "string" ? values.name.trim() : "";
  const name = stored === null ? typedName : stored.name;
  const options = [...cards.map((card) => card.name), PAYMENT_TEXTS.cash, PAYMENT_TEXTS.notSet];
  return missingQuestion("subscription", name, [`payment (${joinWith(options, "or")})`]);
}

// Turns the typed payment of a reply's values into the draft payment it names (or none), or answers the one question.
export function resolveSubscriptionPayment(
  values: Record<string, unknown>,
  ctx: { stored: Stored; loaders: { readPayersForAssistant?(): Promise<readonly PayerCard[]> } },
): Promise<ResolveResult> {
  return resolveNamedItem<PayerCard>({
    values,
    key: "payment",
    load: async () => (ctx.loaders.readPayersForAssistant === undefined ? [] : await ctx.loaders.readPayersForAssistant()),
    match: (words, payers) => {
      const match = matchPayer(words, payers);
      if (match.kind === "payer") {
        if (match.payer === null) return { kind: "pick", value: null };
        if (match.payer === CASH_SOURCE) return { kind: "pick", value: { payer: CASH_SOURCE, label: PAYMENT_TEXTS.cash, cardCurrency: null } };
        const card = payers.find((one) => one.id === match.payer);
        if (card !== undefined) return { kind: "pick", value: { payer: card.id, label: card.name, cardCurrency: card.currency } };
      }
      return { kind: "none" };
    },
    question: (payers) => question(values, ctx.stored, payers),
  });
}
