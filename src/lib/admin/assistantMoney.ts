import { message, readGuarded } from "./assistantReader";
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

export type MoneyMessage = { kind: "message"; reason: "unclear" | "ask"; text: string };
export type MoneyReply = { kind: "income-set"; edit: IncomeEditProposal } | MoneyMessage;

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

// The income is read fresh for the request, outside the unclear guard: a failed read is not an unclear reply.
export const moneyFamily: ReplyFamily<MoneyReply> = {
  kinds: ["income-set"],
  cutOffKinds: ["income-set"],
  async read(reply, ctx: ReaderContext) {
    const { income } = await ctx.readMoneyData();
    return readIncomeReply(reply, income, ctx);
  },
};
