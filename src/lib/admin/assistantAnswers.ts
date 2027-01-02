import { message, notFoundText, readGuarded } from "./assistantReader";
import { monthText } from "./assistantMonth";
import { matchSource, sourceQuestion, type Source } from "./assistantMoneySource";
import { subscriptionsOfTag, type MoneyData } from "./assistantMoneyData";
import { factQuestion, pickFrom } from "./assistantQuestion";
import { which } from "./assistantText";
import { readFacts, type FactsOf } from "./assistantWorkedOut";
import type { ReaderContext, ReplyFamily } from "./assistantFamily";
import { CASH_SOURCE, cashCurrency, currentSpendingMonth, spendingMonthReason, type SpendingAmount } from "./spending";
import { buildMonthPie, noteText, plainIncomeOf } from "./spendingFigures";
import { isComingUp, nextRenewal, renewalDateText } from "./subscriptionRenewal";
import { sortTags } from "./subscriptionTags";
import { monthlyTotals } from "./subscriptionTotals";
import { amountText } from "./subscriptions";
import { isString, literal, nullable, shape } from "./wire";

// Answers the owner's questions about the subscriptions, tags, cards, income and repayments. The model only names which of
// eight questions is meant; every word of the answer is written here from the data read fresh for the request, with the
// screen's own figure rules. Nothing is written and nothing stored is sent anywhere. Client-safe: relative imports only.

export const QUESTION_KINDS = ["monthly-total", "renewals", "card-month", "income", "left-over", "tags", "cards", "repayments"] as const;
export type QuestionKind = (typeof QUESTION_KINDS)[number];
export type AnswerReply = { kind: "message"; reason: "answer" | "unclear" | "ask" | "ambiguous" | "not-found"; text: string };

export const ANSWER_TEXTS = {
  unclear: "The assistant could not answer that. Nothing was changed. Try rewording it.",
  unavailable: "The answer is not available right now. Nothing was changed.",
};

export const ANSWER_KIND = "sub-question";
const ANSWER_LIMIT = 1500;

type MonthArgs = { month: string; amounts: readonly SpendingAmount[] };
type NoArgs = Record<string, never>;
// What each question's handler is given: only what that question uses.
type QuestionArgs = {
  "monthly-total": NoArgs;
  renewals: { today: string };
  "card-month": MonthArgs & { source: Source };
  income: NoArgs;
  "left-over": MonthArgs;
  tags: NoArgs;
  cards: NoArgs;
  repayments: NoArgs;
};

const READ = shape({ kind: literal(ANSWER_KIND), question: isString, source: nullable(isString), month: nullable(isString) });
type Parsed = { kind: typeof ANSWER_KIND; question: QuestionKind; source: string | null; month: string | null };

const ANSWER_FACTS: FactsOf<typeof READ> = { kind: "plain", question: "plain", source: "target", month: "month" };

const toCents = (recorded: number): number => Math.round(recorded * 100);

const compareText = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

function isQuestionKind(value: string): value is QuestionKind {
  return (QUESTION_KINDS as readonly string[]).includes(value);
}

// "<prefix><items>." that stays within the limit: a longer list ends with " and N more." after whole items only.
function listText(prefix: string, items: readonly string[], separator: string): string {
  const full = `${prefix}${items.join(separator)}.`;
  if (full.length <= ANSWER_LIMIT) return full;
  for (let shown = items.length - 1; shown >= 0; shown -= 1) {
    const text = `${prefix}${items.slice(0, shown).join(separator)} and ${items.length - shown} more.`;
    if (text.length <= ANSWER_LIMIT) return text;
  }
  return `${prefix.trimEnd()} and ${items.length} more.`.slice(0, ANSWER_LIMIT);
}

function recordedAmount(data: MoneyData, args: QuestionArgs["card-month"]): string {
  const { source } = args;
  const label = `${source.label}, ${monthText(args.month)}`;
  const found = args.amounts.find((entry) => entry.source === source.source && entry.month === args.month);
  if (found === undefined) return `No amount is recorded for ${source.label} in ${monthText(args.month)}.`;
  return `${label}: ${amountText(source.currency ?? cashCurrency(data.income), toCents(found.amount))}.`;
}

function leftOver(data: MoneyData, args: QuestionArgs["left-over"]): string {
  const income = data.income === null ? { state: "not-set" as const } : plainIncomeOf({ state: "set", income: data.income });
  const pie = buildMonthPie({
    subscriptions: data.subscriptions,
    income: income ?? { state: "not-set" },
    cards: data.cards,
    amounts: args.amounts,
    month: args.month,
    payments: data.payments,
    offsets: data.offsets,
  });
  const month = monthText(args.month);
  const row = pie.rows.find((entry) => entry.kind === "left-over");
  if (row !== undefined && row.cents !== null) return `Left over in ${month}: ${amountText(pie.currency, row.cents)}.`;
  const note = pie.notes.find((entry) => entry.kind === "over-income" || entry.kind === "income-not-set");
  if (note !== undefined) return `${month}: ${noteText(note)}.`;
  return `Nothing is left over in ${month}.`;
}

export const SUBSCRIPTION_QUESTIONS: { [Q in QuestionKind]: (data: MoneyData, args: QuestionArgs[Q]) => string | Promise<string> } = {
  "monthly-total": (data) => {
    if (data.subscriptions.length === 0) return "No subscriptions are stored.";
    return `Monthly total: ${monthlyTotals(data.subscriptions).map((total) => total.text).join(", ")}.`;
  },
  renewals: (data, args) => {
    const coming = data.subscriptions
      .map((subscription) => ({ name: subscription.name, next: nextRenewal(subscription, args.today) }))
      .filter((entry) => isComingUp(entry.next, args.today))
      .sort((a, b) => compareText(a.next, b.next) || compareText(a.name.toLowerCase(), b.name.toLowerCase()));
    if (coming.length === 0) return "Nothing renews in the next 7 days.";
    return listText("Coming up soon: ", coming.map((entry) => `${entry.name} (${renewalDateText(entry.next)})`), "; ");
  },
  "card-month": recordedAmount,
  income: (data) => {
    const income = data.income === null ? null : plainIncomeOf({ state: "set", income: data.income });
    if (income === null || income.state !== "set") return "No monthly income is set.";
    return `Monthly income: ${amountText(income.currency, income.cents)}.`;
  },
  "left-over": leftOver,
  tags: (data) => {
    if (data.tags.length === 0) return "No tags are stored.";
    return listText("Tags: ", sortTags(data.tags).map((tag) => `${tag.name} (${subscriptionsOfTag(tag.id, data).length})`), ", ");
  },
  cards: (data) => {
    if (data.cards.length === 0) return "No cards are stored.";
    return listText("Cards: ", data.cards.map((card) => `${card.name} (${card.currency})`), ", ");
  },
  repayments: (data) => {
    if (data.offsets.length === 0) return "No repayments are stored.";
    const items = data.offsets.map(({ note, amount, source, month }) => {
      const card = source === CASH_SOURCE ? null : data.cards.find((entry) => entry.id === source);
      const label = card === undefined || card === null ? "Cash" : card.name;
      const currency = card === undefined || card === null ? cashCurrency(data.income) : card.currency;
      return `${note}, ${label}, ${monthText(month)}: ${amountText(currency, toCents(amount))}`;
    });
    return listText("Repayments: ", items, "; ");
  },
};

const UNCLEAR = message("unclear", ANSWER_TEXTS.unclear);

// The month asked about (the current Singapore month when none was given), or null when it is out of range.
function monthOf(given: string | null, ctx: ReaderContext): string | null {
  const month = given?.trim() || currentSpendingMonth(ctx.today);
  return spendingMonthReason(month) !== null ? null : month;
}

async function answer(reply: Parameters<ReplyFamily<AnswerReply>["read"]>[0], ctx: ReaderContext): Promise<AnswerReply> {
  const parsed = readGuarded<ReaderContext, Parsed, Parsed | AnswerReply>(
    {
      parse: ({ value }) => (READ(value) && isQuestionKind(value.question) ? { ...value, question: value.question } : null),
      texts: (p) => [p.question, p.source, p.month].filter((text): text is string => text !== null),
      unclear: UNCLEAR,
      build: (p) => p,
    },
    reply,
    ctx,
  );
  if (parsed.kind === "message") return parsed;
  const read = readFacts({
    facts: ANSWER_FACTS,
    values: parsed,
    from: reply.from ?? [],
    earlier: ctx.earlierFrom ?? [],
    ownerWords: ctx.instruction,
    today: ctx.today,
    subject: "spending",
  });
  const values = read.values as { source?: string | null; month?: string | null };
  const unreadMonth = read.unread.filter(({ key }) => key === "month");
  const monthQuestion = (): AnswerReply => message("ask", factQuestion("question", null, unreadMonth, []));
  const data = await ctx.readMoneyData();
  const text = (value: string | Promise<string>) => Promise.resolve(value).then((done) => message("answer", done));
  switch (parsed.question) {
    case "card-month": {
      const typed = values.source?.trim() ?? "";
      const found = typed === "" ? ({ kind: "none" } as const) : pickFrom(matchSource(typed, data.cards), ctx);
      if (found.kind === "many") return message("ambiguous", which("card", found.labels, true));
      if (found.kind === "none") {
        return typed === "" ? message("ask", sourceQuestion("spending question", null, data.cards)) : message("not-found", notFoundText("card", typed));
      }
      if (unreadMonth.length > 0) return monthQuestion();
      const month = monthOf(values.month ?? null, ctx);
      if (month === null) return UNCLEAR;
      const amounts = await ctx.readSpendingAmounts(Number(month.slice(0, 4)));
      return text(SUBSCRIPTION_QUESTIONS["card-month"](data, { source: found.item, month, amounts }));
    }
    case "left-over": {
      if (unreadMonth.length > 0) return monthQuestion();
      const month = monthOf(values.month ?? null, ctx);
      if (month === null) return UNCLEAR;
      const amounts = await ctx.readSpendingAmounts(Number(month.slice(0, 4)));
      return text(SUBSCRIPTION_QUESTIONS["left-over"](data, { month, amounts }));
    }
    case "renewals":
      return text(SUBSCRIPTION_QUESTIONS.renewals(data, { today: ctx.today }));
    case "monthly-total":
    case "income":
    case "tags":
    case "cards":
    case "repayments":
      return text(SUBSCRIPTION_QUESTIONS[parsed.question](data, {}));
  }
}

export const answerFamily: ReplyFamily<AnswerReply> = {
  kinds: [ANSWER_KIND],
  cutOffKinds: [],
  facts: { [ANSWER_KIND]: ANSWER_FACTS },
  async read(reply, ctx) {
    try {
      return await answer(reply, ctx);
    } catch {
      return message("unclear", ANSWER_TEXTS.unavailable);
    }
  },
};
