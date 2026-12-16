import { SUBSCRIPTION_CURRENCIES } from "./subscriptions";
import { PAYMENT_TEXTS, matchPayer } from "./subscriptionPayment";
import type { PayerCard } from "./subscriptionPayment";
import { CASH_SOURCE } from "./spending";
import { missingQuestion } from "./assistantQuestion";
import type { ResolveResult } from "./assistantSectionKit";

// The payment job of the subscriptions section of the assistant: dropping a blank payment, reading the payers only when a
// payment was named, matching the typed words against them and asking the one question when they match no single payer.
// Client-safe: it reads only through the loader it is handed.

type Stored = { name: string; currency: string | null } | null;

// The words of a list, joined as a sentence: "a, b or c".
function orList(items: readonly string[]): string {
  return items.length <= 1 ? items.join("") : `${items.slice(0, -1).join(", ")} or ${items[items.length - 1]}`;
}

function question(values: Record<string, unknown>, stored: Stored, payers: readonly PayerCard[]): ResolveResult {
  const currency = typeof values.currency === "string" && values.currency.trim() !== "" ? values.currency.trim().toUpperCase() : (stored?.currency ?? null);
  const known = currency !== null && (SUBSCRIPTION_CURRENCIES as readonly string[]).includes(currency);
  const cards = known ? payers.filter((card) => card.currency === currency) : payers;
  const typedName = typeof values.name === "string" ? values.name.trim() : "";
  const name = stored === null ? typedName : stored.name;
  const options = [...cards.map((card) => card.name), PAYMENT_TEXTS.cash, PAYMENT_TEXTS.notSet];
  const text = missingQuestion("subscription", name, [`payment (${orList(options)})`]);
  return { kind: "message", message: { kind: "message", reason: "ask", text } };
}

// Turns the typed payment of a reply's values into the draft payment it names (or none), or answers the one question.
export async function resolveSubscriptionPayment(
  values: Record<string, unknown>,
  ctx: { stored: Stored; loaders: { readPayersForAssistant?(): Promise<readonly PayerCard[]> } },
): Promise<ResolveResult> {
  const { payment: typedValue, ...rest } = values;
  const typed = typeof typedValue === "string" ? typedValue : "";
  if (typed.trim() === "") return { kind: "values", values: rest };
  const payers = ctx.loaders.readPayersForAssistant === undefined ? [] : await ctx.loaders.readPayersForAssistant();
  const match = matchPayer(typed, payers);
  if (match.kind === "payer") {
    if (match.payer === null) return { kind: "values", values: { ...rest, payment: null } };
    if (match.payer === CASH_SOURCE) {
      return { kind: "values", values: { ...rest, payment: { payer: CASH_SOURCE, label: PAYMENT_TEXTS.cash, cardCurrency: null } } };
    }
    const card = payers.find((one) => one.id === match.payer);
    if (card !== undefined) {
      return { kind: "values", values: { ...rest, payment: { payer: card.id, label: card.name, cardCurrency: card.currency } } };
    }
  }
  return question(values, ctx.stored, payers);
}
