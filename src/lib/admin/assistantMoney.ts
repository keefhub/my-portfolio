import { message, readGuarded } from "./assistantReader";
import { monthOfWords, monthText } from "./assistantMonth";
import { matchSource, sourceQuestion, type Source } from "./assistantMoneySource";
import { factQuestion, pickFrom } from "./assistantQuestion";
import { which } from "./assistantText";
import { marksOf, readFacts, type FactsOf, type ReadFactsResult, type ReplyMarks, type WorkedMark } from "./assistantWorkedOut";
import { cashCurrency, checkSpendingEntry, currentSpendingMonth, spendingProblemMessage, spendingMonthReason, type SpendingAmount, type SpendingCard } from "./spending";
import type { SubscriptionCurrency } from "./subscriptions";
import type { FromEntry, ModelReply } from "./assistantParse";
import type { ReaderContext, ReplyFamily } from "./assistantFamily";
import { SUGGEST_FIELDS, missingFacts, suggestedKeys } from "./assistantSuggest";
import { checkIncome, incomeProblemMessage, type Income } from "./subscriptionIncome";
import { isNumber, isString, literal, nullable, shape } from "./wire";

// Turns the model's reply about the monthly income into a checked proposal or a plain message. Client-safe: it reads
// nothing but the records its loaders hand it, writes nothing and logs nothing. Relative imports only.

export type IncomeEditProposal = {
  before: Income | null;
  after: { amount: number; currency: string };
  problems: { amount?: string; currency?: string };
  suggested?: string[];
};

export type MoneyMessage = { kind: "message"; reason: "unclear" | "ask" | "ambiguous"; text: string };
export type SpendEditProposal = {
  source: string;
  sourceLabel: string;
  month: string;
  currency: SubscriptionCurrency;
  before: number | null;
  after: number;
  problems: { amount?: string; month?: string };
  suggested?: string[];
};

export type MoneyReply =
  | { kind: "income-set"; edit: IncomeEditProposal; marks?: ReplyMarks }
  | { kind: "spend-set"; edit: SpendEditProposal; marks?: ReplyMarks }
  | MoneyMessage;

export const MONEY_MESSAGES = {
  unclearIncome: "The assistant could not prepare an income change from that. Nothing was changed. Try rewording it.",
  unclearSpending: "The assistant could not prepare a spending change from that. Nothing was changed. Try rewording it.",
  incomeRejected: "Nothing was changed.",
  incomeSaved: "Income saved.",
  incomeNotSaved: "The income was not saved. Try again.",
  incomeChanged: "The income changed since the proposal was made. Nothing was saved. Ask again for a fresh proposal.",
  spendingSaved: "Amount saved.",
  spendingNotSaved: "The amount was not saved. Try again.",
  spendingChanged: "The amount changed since the proposal was made. Nothing was saved. Ask again for a fresh proposal.",
  cardGone: "The card no longer exists. Nothing was saved.",
};

const DEFAULT_CURRENCY = "SGD";

const READ = shape({ kind: literal("income-set"), amount: nullable(isNumber), currency: nullable(isString) });

const INCOME_FACTS: FactsOf<typeof READ> = { kind: "plain", amount: "number", currency: "choice" };

// The needed facts that are absent or not understood, in the section's field order.
function askedFacts(subject: "income" | "spending", read: ReadFactsResult): string[] {
  const missing = new Set([...missingFacts(subject, read.values as { amount?: number }), ...read.unread.map(({ key }) => key)]);
  return Object.keys(SUGGEST_FIELDS[subject]).filter((key) => missing.has(key));
}

function buildIncome(read: ReadFactsResult, income: Income | null, instruction: string): MoneyReply {
  const values = read.values as { amount?: number | null; currency?: string | null };
  const amount = values.amount ?? null;
  const asked = askedFacts("income", read);
  if (amount === null || asked.length > 0 || read.unread.length > 0) {
    return message("ask", factQuestion("monthly income", null, read.unread, asked));
  }
  const given = values.currency?.trim().toUpperCase() ?? null;
  const currency = given ?? DEFAULT_CURRENCY;
  const problems: { amount?: string; currency?: string } = {};
  const amountCheck = checkIncome({ amount, currency: DEFAULT_CURRENCY });
  if (!amountCheck.ok) problems.amount = incomeProblemMessage(amountCheck.problem);
  const currencyCheck = checkIncome({ amount: 0, currency });
  if (!currencyCheck.ok) problems.currency = incomeProblemMessage(currencyCheck.problem);
  // A currency the reply does not name takes the default, which is marked unless the owner typed it.
  const suggested = given === null ? suggestedKeys("income", { currency }, instruction) : read.suggested;
  return {
    kind: "income-set",
    edit: { before: income, after: { amount, currency }, problems, ...(suggested.length > 0 ? { suggested } : {}) },
    ...marksOf(read.worked),
  };
}

type IncomeContext = { instruction: string; today?: string; earlierFrom?: readonly FromEntry[] };

export function readIncomeReply(reply: ModelReply, income: Income | null, context: IncomeContext): MoneyReply {
  return readGuarded<IncomeContext, { amount: number | null; currency: string | null }, MoneyReply>(
    {
      parse: ({ value }) => (READ(value) ? value : null),
      texts: (parsed) => (parsed.currency === null ? [] : [parsed.currency]),
      unclear: message("unclear", MONEY_MESSAGES.unclearIncome),
      build: (parsed, ctx): MoneyReply => {
        const read = readFacts({
          facts: INCOME_FACTS,
          values: parsed,
          from: reply.from ?? [],
          earlier: ctx.earlierFrom ?? [],
          ownerWords: ctx.instruction,
          today: ctx.today ?? "",
          subject: "income",
        });
        return buildIncome(read, income, ctx.instruction);
      },
    },
    reply,
    context,
  );
}

// ---- The spending of a card or Cash for one month

const SPEND_READ = shape({
  kind: literal("spend-set"),
  source: nullable(isString),
  month: nullable(isString),
  amount: nullable(isNumber),
  currency: nullable(isString),
});

type SpendParsed = { source: string | null; month: string | null; amount: number | null; currency: string | null };

const SPEND_FACTS: FactsOf<typeof SPEND_READ> = { kind: "plain", source: "target", month: "month", amount: "number", currency: "choice" };

// What is known once the card and the month are resolved; the stored amount is read next, outside the unclear guard.
type SpendPending = {
  kind: "pending";
  found: Source;
  month: string;
  suggested: string[];
  worked: WorkedMark[];
  amount: number;
  typedCurrency: string | null;
  ownCurrency: SubscriptionCurrency;
};

function spendProblems(pending: SpendPending): { amount?: string; month?: string } {
  const problems: { amount?: string; month?: string } = {};
  const check = checkSpendingEntry({ source: pending.found.source, month: pending.month, amount: pending.amount });
  if (!check.ok) {
    if (check.problem === "month-invalid") problems.month = spendingProblemMessage(check.problem);
    else problems.amount = spendingProblemMessage(check.problem);
  }
  if (problems.amount === undefined && pending.typedCurrency !== null && pending.typedCurrency !== pending.ownCurrency) {
    problems.amount = `${pending.found.label} amounts are in ${pending.ownCurrency}, not ${pending.typedCurrency}.`;
  }
  return problems;
}

function buildSpend(read: ReadFactsResult, data: { cards: SpendingCard[]; income: Income | null }, ctx: ReaderContext): MoneyReply | SpendPending {
  const values = read.values as Partial<SpendParsed>;
  const found = values.source == null ? { kind: "none" as const } : pickFrom(matchSource(values.source, data.cards), ctx);
  if (found.kind === "many") return message("ambiguous", which("card", found.labels, true));
  if (found.kind === "none") return message("ask", sourceQuestion("spending amount", null, data.cards));
  const asked = askedFacts("spending", read);
  const amount = values.amount ?? null;
  if (amount === null || asked.length > 0 || read.unread.length > 0) {
    return message("ask", factQuestion("spending", found.item.label, read.unread, asked));
  }
  const word = values.month?.trim() || null;
  const month = word ?? currentSpendingMonth(ctx.today);
  return {
    kind: "pending",
    found: found.item,
    month,
    // A month the reply does not name is the current one, marked unless the owner typed it.
    suggested: word === null ? suggestedKeys("spending", { month: monthText(month) }, ctx.instruction) : read.suggested,
    worked: read.worked,
    amount,
    typedCurrency: values.currency?.trim().toUpperCase() ?? null,
    ownCurrency: found.item.currency ?? cashCurrency(data.income),
  };
}

function finishSpend(pending: SpendPending, amounts: readonly SpendingAmount[]): MoneyReply {
  const problems = spendProblems(pending);
  const stored = amounts.find((entry) => entry.source === pending.found.source && entry.month === pending.month);
  const { suggested, worked } = pending;
  return {
    kind: "spend-set",
    edit: {
      source: pending.found.source,
      sourceLabel: pending.found.label,
      month: pending.month,
      currency: pending.ownCurrency,
      before: stored === undefined ? null : stored.amount,
      after: pending.amount,
      problems,
      ...(suggested.length > 0 ? { suggested } : {}),
    },
    ...marksOf(worked),
  };
}

// The cards and income are read outside the unclear guard; the amounts only for a valid month, so a failed read reaches the caller.
async function readSpending(reply: ModelReply, ctx: ReaderContext): Promise<MoneyReply> {
  const data = await ctx.readMoneyData();
  const built = readGuarded<ReaderContext, SpendParsed, MoneyReply | SpendPending>(
    {
      parse: ({ value }) => (SPEND_READ(value) ? value : null),
      texts: (parsed) => [parsed.source, parsed.month, parsed.currency].filter((text): text is string => text !== null),
      unclear: message("unclear", MONEY_MESSAGES.unclearSpending),
      build: (parsed, c) => {
        const read = readFacts({
          facts: SPEND_FACTS,
          values: parsed,
          from: reply.from ?? [],
          earlier: c.earlierFrom ?? [],
          ownerWords: c.instruction,
          today: c.today,
          subject: "spending",
        });
        return buildSpend(read, data, c);
      },
    },
    reply,
    ctx,
  );
  if (built.kind !== "pending") return built;
  if (spendingMonthReason(built.month) !== null) return finishSpend(built, []);
  return finishSpend(built, await ctx.readSpendingAmounts(Number(built.month.slice(0, 4))));
}

export const moneyFamily: ReplyFamily<MoneyReply> = {
  kinds: ["income-set", "spend-set"],
  cutOffKinds: ["income-set", "spend-set"],
  facts: { "income-set": INCOME_FACTS, "spend-set": SPEND_FACTS },
  async read(reply, ctx: ReaderContext) {
    if (reply.kind === "spend-set") return readSpending(reply, ctx);
    const { income } = await ctx.readMoneyData();
    return readIncomeReply(reply, income, ctx);
  },
};
