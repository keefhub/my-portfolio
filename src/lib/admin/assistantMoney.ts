import { message, readGuarded, typedChecks } from "./assistantReader";
import { monthOfWords, monthText, monthWordTyped } from "./assistantMonth";
import { matchSource, sourceQuestion, type Source } from "./assistantMoneySource";
import { pickFrom } from "./assistantQuestion";
import { which } from "./assistantText";
import { cashCurrency, checkSpendingEntry, currentSpendingMonth, spendingProblemMessage, spendingMonthReason, type SpendingAmount, type SpendingCard } from "./spending";
import type { SubscriptionCurrency } from "./subscriptions";
import type { ModelReply } from "./assistantParse";
import type { ReaderContext, ReplyFamily } from "./assistantFamily";
import { missingQuestion } from "./assistantQuestion";
import { missingFacts, suggestedKeys } from "./assistantSuggest";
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

export type MoneyReply = { kind: "income-set"; edit: IncomeEditProposal } | { kind: "spend-set"; edit: SpendEditProposal } | MoneyMessage;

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

// The number tokens of the instruction (a leading minus, digits with commas and decimals; commas dropped).
function numberTokens(instruction: string): number[] {
  const found = instruction.match(/-?\d[\d,]*(?:\.\d+)?/g) ?? [];
  return found.map((token) => Number(token.replace(/,/g, "")));
}

function escaped(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

// Whether the word is a whole word of the instruction, ignoring capitals.
function wordTyped(word: string, instruction: string): boolean {
  const wanted = word.trim();
  if (wanted === "") return false;
  return new RegExp(`(?<![\\p{L}\\p{N}])${escaped(wanted)}(?![\\p{L}\\p{N}])`, "iu").test(instruction);
}

function buildIncome(parsed: { amount: number | null; currency: string | null }, income: Income | null, instruction: string): MoneyReply {
  const { amount } = parsed;
  const facts = missingFacts("income", { amount, currency: parsed.currency });
  if (amount === null || facts.length > 0) return message("ask", missingQuestion("monthly income", null, facts.length > 0 ? facts : ["amount"]));
  const typedCurrency = parsed.currency === null ? null : parsed.currency.trim().toUpperCase();
  const currency = typedCurrency ?? DEFAULT_CURRENCY;
  const problems: { amount?: string; currency?: string } = {};
  const amountCheck = checkIncome({ amount, currency: DEFAULT_CURRENCY });
  if (!amountCheck.ok) problems.amount = incomeProblemMessage(amountCheck.problem);
  const currencyCheck = checkIncome({ amount: 0, currency });
  if (!currencyCheck.ok) problems.currency = incomeProblemMessage(currencyCheck.problem);
  const suggested = suggestedKeys("income", { amount, currency }, instruction);
  return {
    kind: "income-set",
    edit: { before: income, after: { amount, currency }, problems, ...(suggested.length > 0 ? { suggested } : {}) },
  };
}

export function readIncomeReply(reply: ModelReply, income: Income | null, context: { instruction: string }): MoneyReply {
  return readGuarded(
    {
      parse: ({ value }) => (READ(value) ? value : null),
      texts: (parsed) => (parsed.currency === null ? [] : [parsed.currency]),
      typed: (parsed, ctx) =>
        (parsed.amount === null || numberTokens(ctx.instruction).includes(parsed.amount)) &&
        (parsed.currency === null || wordTyped(parsed.currency, ctx.instruction)),
      unclear: message("unclear", MONEY_MESSAGES.unclearIncome),
      build: (parsed, ctx): MoneyReply => buildIncome(parsed, income, ctx.instruction),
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

// What is known once the card and the month are resolved; the stored amount is read next, outside the unclear guard.
type SpendPending = {
  kind: "pending";
  found: Source;
  month: string;
  monthWord: string;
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

function buildSpend(parsed: SpendParsed, data: { cards: SpendingCard[]; income: Income | null }, ctx: ReaderContext): MoneyReply | SpendPending {
  const found = parsed.source === null ? { kind: "none" as const } : pickFrom(matchSource(parsed.source, data.cards), ctx);
  if (found.kind === "many") return message("ambiguous", which("card", found.labels, true));
  if (found.kind === "none") return message("ask", sourceQuestion("spending amount", null, data.cards));
  if (parsed.amount === null) return message("ask", missingQuestion("spending", found.item.label, ["amount"]));
  const word = parsed.month === null ? null : parsed.month.trim();
  const month = word === null ? currentSpendingMonth(ctx.today) : monthOfWords(word, ctx.today);
  if (month === null) return message("unclear", MONEY_MESSAGES.unclearSpending);
  return {
    kind: "pending",
    found: found.item,
    month,
    monthWord: word ?? monthText(month),
    amount: parsed.amount,
    typedCurrency: parsed.currency === null ? null : parsed.currency.trim().toUpperCase(),
    ownCurrency: found.item.currency ?? cashCurrency(data.income),
  };
}

function finishSpend(pending: SpendPending, amounts: readonly SpendingAmount[], instruction: string): MoneyReply {
  const problems = spendProblems(pending);
  const stored = amounts.find((entry) => entry.source === pending.found.source && entry.month === pending.month);
  const suggested = suggestedKeys("spending", { month: pending.monthWord }, instruction);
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
  };
}

// The cards and income are read outside the unclear guard; the amounts only for a valid month, so a failed read reaches the caller.
async function readSpending(reply: ModelReply, ctx: ReaderContext): Promise<MoneyReply> {
  const data = await ctx.readMoneyData();
  const checks = typedChecks(ctx.instruction, "strict");
  const built = readGuarded<ReaderContext, SpendParsed, MoneyReply | SpendPending>(
    {
      parse: ({ value }) => (SPEND_READ(value) ? value : null),
      texts: (parsed) => [parsed.source, parsed.month, parsed.currency].filter((text): text is string => text !== null),
      typed: (parsed, c) =>
        (parsed.amount === null || numberTokens(c.instruction).includes(parsed.amount)) &&
        (parsed.month === null || monthWordTyped(parsed.month, c.instruction)) &&
        (parsed.source === null || checks.target(parsed.source)) &&
        (parsed.currency === null || wordTyped(parsed.currency, c.instruction)),
      unclear: message("unclear", MONEY_MESSAGES.unclearSpending),
      build: (parsed, c) => buildSpend(parsed, data, c),
    },
    reply,
    ctx,
  );
  if (built.kind !== "pending") return built;
  if (spendingMonthReason(built.month) !== null) return finishSpend(built, [], ctx.instruction);
  return finishSpend(built, await ctx.readSpendingAmounts(Number(built.month.slice(0, 4))), ctx.instruction);
}

export const moneyFamily: ReplyFamily<MoneyReply> = {
  kinds: ["income-set", "spend-set"],
  cutOffKinds: ["income-set", "spend-set"],
  async read(reply, ctx: ReaderContext) {
    if (reply.kind === "spend-set") return readSpending(reply, ctx);
    const { income } = await ctx.readMoneyData();
    return readIncomeReply(reply, income, ctx);
  },
};
