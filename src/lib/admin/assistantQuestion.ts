import type { MessageReason } from "./assistant";
import type { ReplyFamily } from "./assistantFamily";
import { readGuarded } from "./assistantReader";
import type { Found } from "./assistantReader";
import { normalise, quotedFragments, wordsOf } from "./assistantText";
import { isObject, isString } from "./wire";

// The rules of a question turn: the reasons that make a message a question, the which-section question the model may ask,
// and how the owner's reply to a which-one question is read. Client-safe: it reads nothing, writes nothing and logs nothing.

export const QUESTION_REASONS = ["ambiguous", "ask"] as const satisfies readonly MessageReason[];
export const ASK_KIND = "ask";
export const ASK_TEXT_LIMIT = 200;
export const ASK_REPEAT_LIMIT = 3;
export const ASK_MESSAGES = {
  unclear: "The assistant could not prepare a task from that. Nothing was changed. Try rewording it.",
  giveUp: "The assistant could not tell which one you mean. Type the full title and try again. Nothing was changed.",
} as const;

export type PickState = { pick: number | null; candidates: string[] };

export function isQuestionReply(reply: { kind: string; reason?: unknown }): boolean {
  return reply.kind === "message" && typeof reply.reason === "string" && (QUESTION_REASONS as readonly string[]).includes(reply.reason);
}

// ---- The question about a needed fact the owner left out

const FACT_WORDS: Record<string, string> = {
  title: "title",
  company: "company",
  start: "start month",
  end: "end month",
  category: "category name",
  email: "email address",
  resumeLink: "resume link",
  day: "renewal day",
  period: "billing period",
  dueDate: "due date",
  due: "due date",
  tags: "tag",
  addTags: "tag",
  tech: "tech name",
  addTech: "tech name",
  removeTech: "tech name",
  tools: "tool name",
  addTools: "tool name",
  removeTools: "tool name",
  github: "GitHub link",
  demo: "demo link",
  repeats: "repeat",
};
const LABEL_LIMIT = 80;

// A subscription's month is the month it renews in.
function factWord(noun: string, fact: string): string {
  if (fact === "month") return noun === "subscription" ? "renewal month" : "month";
  return Object.hasOwn(FACT_WORDS, fact) ? FACT_WORDS[fact] : fact;
}

export function missingQuestion(noun: string, label: string | null, facts: readonly string[]): string {
  const names = facts.map((fact) => factWord(noun, fact));
  const joined = names.length <= 1 ? names.join("") : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
  const clean = label === null ? "" : label.replace(/\s+/g, " ").trim();
  const target = clean !== "" && clean.length <= LABEL_LIMIT ? `the ${noun} "${clean}"` : `this ${noun}`;
  return `What ${names.length === 1 ? "is" : "are"} the ${joined} of ${target}?`;
}

// One sentence for each part that was not understood.
export function notUnderstood(unread: readonly { words: string }[]): string[] {
  return [...new Set(unread.map(({ words }) => `"${words}" was not understood.`))];
}

// The not-understood sentences, then the one question naming every unread and missing fact. The
// missing facts come first, so a caller that lists the unread ones among them sets the order they are named in.
export function factQuestion(
  noun: string,
  label: string | null,
  unread: readonly { key: string; words: string }[],
  missing: readonly string[],
): string {
  const facts = [...new Set([...missing, ...unread.map(({ key }) => key)])];
  return [...notUnderstood(unread), missingQuestion(noun, label, facts)].join(" ");
}

// ---- Reading the owner's reply to a which-one question

const ORDINALS = ["first", "second", "third", "fourth", "fifth", "sixth", "seventh", "eighth", "ninth", "tenth"];
const STOP_WORDS = new Set(["the", "one", "please", "i", "mean", "it", "is", "a", "an", "of"]);

function unquote(text: string): string {
  return normalise(text.trim().replace(/^"+|"+$/g, ""));
}

// The forms a label can be matched by: itself, and its title when it reads `"Title" (extra)` or `Title (extra)`.
function forms(label: string): string[] {
  const whole = unquote(label);
  const found = /^"([^"]+)"\s*\(.*\)\s*$/.exec(label.trim()) ?? /^(.+?)\s*\([^()]*\)\s*$/.exec(label.trim());
  const title = found === null ? null : unquote(found[1]);
  return title !== null && title !== "" && title !== whole ? [whole, title] : [whole];
}

// 1-based position named by an ordinal reply, "last" as -1, or null when the reply names none.
function position(reply: string): number | null {
  const parts = wordsOf(reply);
  if (parts.length === 0 || parts.length > 5) return null;
  const last = parts[parts.length - 1];
  const rest = parts.slice(0, -1);
  if (parts.length === 1 && last === "last") return -1;
  if (rest.length === 0 || (rest.length === 1 && ["the", "number", "option"].includes(rest[0])) || (rest.length === 2 && rest[0] === "the" && rest[1] === "number")) {
    if (/^\d+$/.test(last)) return Number(last);
    const ordinal = ORDINALS.indexOf(last);
    if (ordinal >= 0) return ordinal + 1;
    const suffixed = /^(\d+)(st|nd|rd|th)$/.exec(last);
    if (suffixed !== null) return Number(suffixed[1]);
    if (last === "last") return -1;
  }
  // "the second one", "option 2 please": an ordinal or number as any word of a short reply.
  for (const part of parts) {
    if (/^\d+$/.test(part)) return Number(part);
    const index = ORDINALS.indexOf(part);
    if (index >= 0) return index + 1;
    const suffixed = /^(\d+)(st|nd|rd|th)$/.exec(part);
    if (suffixed !== null) return Number(suffixed[1]);
    if (part === "last") return -1;
  }
  return null;
}

function only(indexes: number[]): number | null {
  return indexes.length === 1 ? indexes[0] : null;
}

export function resolvePick(text: string, labels: readonly string[]): number | null {
  if (labels.length === 0) return null;
  const reply = unquote(text);
  if (reply === "") return null;
  const all = labels.map(forms);
  const indexes = labels.map((_, index) => index);

  // (a) the reply is exactly one label.
  const equal = only(indexes.filter((index) => all[index].includes(reply)));
  if (equal !== null) return equal;

  // (b) a position; a position out of range is no pick and never falls through.
  const at = position(reply);
  if (at !== null) {
    if (at === -1) return labels.length - 1;
    return at >= 1 && at <= labels.length ? at - 1 : null;
  }

  // (c) one label holds the reply, or the reply holds one label.
  const holds = only(indexes.filter((index) => all[index].some((form) => form.includes(reply))));
  if (holds !== null) return holds;
  const held = only(indexes.filter((index) => all[index].some((form) => form !== "" && reply.includes(form))));
  if (held !== null) return held;

  // (d) every remaining word is held by exactly one label.
  const remaining = wordsOf(reply).filter((word) => !STOP_WORDS.has(word));
  if (remaining.length === 0) return null;
  const owners = remaining.map((word) => indexes.filter((index) => wordsOf(all[index][0]).includes(word) || all[index].some((form) => wordsOf(form).includes(word))));
  if (owners.some((list) => list.length !== 1)) return null;
  const first = owners[0][0];
  return owners.every((list) => list[0] === first) ? first : null;
}

// A many result narrowed to the picked item; a many result that stays many tells the state which labels were offered.
export function pickFrom<T>(found: Found<T>, state?: PickState): Found<T> {
  if (state === undefined || found.kind !== "many") return found;
  const { pick } = state;
  if (pick !== null && Number.isInteger(pick) && pick >= 0 && pick < found.items.length) return { kind: "one", item: found.items[pick] };
  state.candidates.push(...found.labels);
  return found;
}

// ---- The which-section question the model may ask

type AskReply = { kind: "message"; reason: "ask" | "unclear"; text: string };

const UNCLEAR: AskReply = { kind: "message", reason: "unclear", text: ASK_MESSAGES.unclear };

export const askFamily: ReplyFamily<AskReply> = {
  cutOffKinds: [],
  facts: { [ASK_KIND]: { kind: "plain", text: "plain" } },
  async read(reply, ctx) {
    return readGuarded(
      {
        parse: (r): string | null => {
          const value = r.value;
          if (!isObject(value) || value.kind !== ASK_KIND || !isString(value.text)) return null;
          const text = value.text.trim();
          if (text.length < 1 || text.length > ASK_TEXT_LIMIT || /[\r\n\u2028\u2029]/.test(text) || !text.endsWith("?")) return null;
          return text;
        },
        texts: (text) => [text],
        typed: (text, c) => {
          const said = normalise(c.instruction);
          return quotedFragments(text).every((fragment) => said.includes(normalise(fragment)));
        },
        unclear: UNCLEAR,
        build: (text): AskReply => ({ kind: "message", reason: "ask", text }),
      },
      reply,
      ctx,
    );
  },
};
