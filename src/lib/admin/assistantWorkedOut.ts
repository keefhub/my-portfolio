import { WEEKDAYS, bareDayWords, countsFromToday, dayOfWords } from "./assistantDay";
import { monthOfWords } from "./assistantMonth";
import { numberPhrases, readNumber } from "./assistantNumbers";
import type { FromEntry } from "./assistantParse";
import type { Heard } from "./assistantReader";
import { MONTHLY_WORDS, SUGGEST_FIELDS, YEARLY_WORDS, suggestedKeys } from "./assistantSuggest";
import type { FieldPolicy, SuggestSubject, SuggestValue } from "./assistantSuggest";
import { escapeRegExp, normalise, saidFigures, saidWhole, typedIn, wholeMentions, wordTyped, wordsOf } from "./assistantText";
import { backsName, wordFit } from "./assistantWordFit";
import { MONTH_NAMES, SUBSCRIPTION_CURRENCIES } from "./subscriptions";
import { isDayText } from "./calendar";
import { isMonthText } from "./months";
import { isObject, isString, listOf, shapeWith, type Guard } from "./wire";

// The one rule for a value of a model reply: it is copied from the owner's words, worked out from them (and marked),
// suggested, absent or not understood. Client-safe: it reads no stored record, sends nothing and logs nothing.

export type FactKind = "number" | "choice" | "month" | "day" | "name" | "exact" | "drafted" | "target" | "plain";
// `row` is the card row the field marks when it differs from the field; `compare` is the form two texts are compared in.
export type FactDecl = FactKind | { fact: FactKind; row?: string; compare?: (text: string) => string };
export type FactRecord = { readonly [key: string]: FactDecl | FactRecord };

type FactEntry<V> = V extends readonly (infer I)[]
  ? I extends object
    ? FactDecl | FactsFor<I>
    : FactDecl
  : V extends object
    ? FactDecl | FactsFor<V>
    : FactDecl;
type FactsFor<T> = { [K in keyof T]-?: FactEntry<NonNullable<T[K]>> };
// One declaration for each key the guard takes, nested for objects and lists of objects.
export type FactsOf<G> = G extends Guard<infer T> ? FactsFor<T> : never;

export type WorkedMark = { key: string; words: string; value?: string };
export type ReplyMarks = { worked?: WorkedMark[] };

export const isReplyMarks: Guard<ReplyMarks> = shapeWith(
  {},
  { worked: listOf(shapeWith({ key: isString, words: isString }, { value: isString })) },
);

// The `marks` key of a proposal reply, absent when nothing was worked out.
export function marksOf(worked: WorkedMark[]): { marks?: ReplyMarks } {
  return worked.length > 0 ? { marks: { worked } } : {};
}

export function workedText(mark: WorkedMark): string {
  return `Worked out from "${mark.words}"`;
}

// Whether the owner wrote every part of a text that stands between its marked figures. A figure is cut out only where
// it stands whole: "5" is not cut from "50", "15", "2025" or "1.5".
function ownedBesides(text: string, figures: readonly string[], ownerWords: string): boolean {
  return figures
    .map((figure) => new RegExp(`(?<!\\d[.,]?)${escapeRegExp(figure)}(?![.,]?\\d)`, "u"))
    .reduce((parts, whole) => parts.flatMap((part) => part.split(whole)), [text])
    .map((part) => part.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, ""))
    .every((part) => part === "" || saidWhole(part, ownerWords));
}

// A value carries the worked mark or "Suggested", never both. A mark of the whole value drops "Suggested". A mark of a
// figure or of a list item keeps it only for what is left: a text the owner did not write, or an item with no mark.
export function suggestedBeside(
  keys: readonly string[],
  worked: readonly WorkedMark[],
  values: Readonly<Record<string, unknown>>,
  ownerWords: string,
): string[] {
  return keys.filter((key) => {
    const marks = worked.filter((mark) => mark.key === key);
    if (marks.length === 0) return true;
    if (marks.some((mark) => mark.value === undefined)) return false;
    const marked = marks.map((mark) => mark.value ?? "");
    const parts = [values[key]].flat().filter(isString);
    return parts.length === 0 || parts.some((part) => !marked.includes(part) && !ownedBesides(part, marked, ownerWords));
  });
}

// ---- One value

type Field = {
  key: string;
  policy: FieldPolicy | undefined;
  policyKey: string;
  subject: SuggestSubject;
  ownerWords: string;
  today: string;
  compare?: (text: string) => string;
  // The owner's words the reply quoted for this value, and those an earlier reply of the chat quoted for the field.
  quoted: FromEntry[];
  earlier: FromEntry[];
  // One item of a list: quoted words stand in for it only when their entry names it.
  listItem: boolean;
};

type Outcome =
  | { type: "pass" | "copied" | "suggested" | "unbacked"; value: unknown }
  | { type: "worked"; value: unknown; words: string }
  | { type: "unread"; words: string }
  // Only "$", dollars or bucks: no currency of their own.
  | { type: "dollars" };

const copied = (value: unknown): Outcome => ({ type: "copied", value });
const worked = (value: unknown, words: string): Outcome => ({ type: "worked", value, words });
const unbacked = (value: unknown): Outcome => ({ type: "unbacked", value });
const unread = (words: string): Outcome => ({ type: "unread", words });

const mayBeSuggested = (policy: FieldPolicy | undefined): boolean => policy === "judgement" || policy === "worded" || policy === "default";

// Whether `suggestedKeys` takes the value as typed; null when the field is one it does not judge.
function typedBySuggest(value: unknown, f: Field): boolean | null {
  if (!mayBeSuggested(f.policy)) return null;
  return !suggestedKeys(f.subject, { [f.policyKey]: value as SuggestValue }, f.ownerWords).includes(f.policyKey);
}

function earlierWords(f: Field, gives: (words: string) => boolean): string | null {
  return f.earlier.find((entry) => gives(entry.words))?.words ?? null;
}

// ---- Numbers

function numberOutcome(value: unknown, f: Field): Outcome {
  for (const { words } of f.quoted) {
    const read = readNumber(words);
    if (read?.kind !== "value" || read.value !== value) return unread(words);
  }
  // A figure is typed only as the whole figure the owner wrote, never a part of it or a k or m form.
  const whole = saidFigures(f.ownerWords).some(
    (figure) => figure.value === value && figure.said === value && !/[km]$/.test(figure.form),
  );
  if (whole && typedBySuggest(value, f) !== false) return copied(value);
  const quoted = f.quoted[0]?.words ?? earlierWords(f, (words) => gaveNumber(words, value));
  if (quoted !== null) return worked(value, quoted);
  if (f.policy === "judgement") return unbacked(value);
  const phrase = numberPhrases(f.ownerWords).find((found) => found.value === value);
  return phrase === undefined ? unbacked(value) : worked(value, phrase.text);
}

function gaveNumber(words: string, value: unknown): boolean {
  const read = readNumber(words);
  return read?.kind === "value" && read.value === value;
}

// ---- Months

const SHORT_MONTHS = MONTH_NAMES.map((name) => name.slice(0, 3).toLowerCase());
// A month's name in full or short; September is also "Sept".
const monthPattern = (name: string): string =>
  name === "September" ? "Sep(?:t(?:ember)?)?" : `${name.slice(0, 3)}(?:${name.slice(3)})?`;
const MONTH_NAME = `(?:${MONTH_NAMES.map(monthPattern).join("|")})`;
// The bare word "may" is a month only with a year, or after a word that leads to a date.
const MAY_LEADS = new Set(["in", "since", "from", "until", "till", "to", "by", "last", "this", "next"]);

function isModalMay(text: string, at: number): boolean {
  if (!/^may(?!\p{L})(?![\s,]*(?:of\s+)?\d{4})/iu.test(text.slice(at))) return false;
  const before = /(\p{L}+)\s+$/u.exec(text.slice(0, at))?.[1];
  return before === undefined || !MAY_LEADS.has(before.toLowerCase());
}

// Whether month words are the owner's: whole words, and not only as the modal "may".
function saidMonth(value: string, ownerWords: string): boolean {
  const said = normalise(ownerWords);
  return wholeMentions(value, said).some(({ start, end }) => {
    const mays = [...said.slice(start, end).matchAll(/(?<!\p{L})may(?!\p{L})/gu)];
    return mays.length === 0 || mays.some((may) => !isModalMay(said, start + may.index));
  });
}

// Whether the month was typed with its year, as "March 2025", "03/2025" or "2025-03".
export function monthTyped(month: string, words: string): boolean {
  if (words.includes(month)) return true;
  const year = month.slice(0, 4);
  const number = Number(month.slice(5, 7));
  const name = `${monthPattern(MONTH_NAMES[number - 1])}(?!\\p{L})`;
  const gap = "[\\s.,]*(?:of\\s+)?";
  const padded = String(number).padStart(2, "0");
  const dated = [
    `\\b${name}${gap}${year}\\b`,
    `\\b${year}${gap}${name}\\b`,
    `\\b0?${number}\\s*/\\s*${year}\\b`,
    `\\b${year}\\s*/\\s*${padded}\\b`,
  ];
  return dated.some((pattern) => new RegExp(pattern, "iu").test(words));
}

// Whether the quoted words are a month with its year and nothing else.
function onlyDatedMonth(month: string, words: string): boolean {
  const alone = new RegExp(`^(?:${MONTH_NAME}[\\s.,]*(?:of\\s+)?\\d{4}|\\d{4}[\\s.,-]*(?:${MONTH_NAME}|\\d{2})|\\d{1,2}\\s*/\\s*\\d{4}|\\d{4}\\s*/\\s*\\d{2})$`, "i");
  return alone.test(words.trim()) && monthTyped(month, words);
}

// The shortest phrase of the owner's that reads as this very month.
function monthPhrase(month: string, f: Field): string | null {
  const pattern = new RegExp(
    `(?<!\\p{L})(?:(?:last|this)\\s+month|(?:(?:last|this)\\s+)?${MONTH_NAME}(?!\\p{L})(?:\\s+(?:of\\s+)?(?:\\d{4}|\\d{2})(?!\\d))?(?:\\s+(?:last|this)\\s+year)?)(?!\\p{L})`,
    "giu",
  );
  const found = [...f.ownerWords.matchAll(pattern)].find(
    (match) => !isModalMay(f.ownerWords, match.index) && monthOfWords(match[0], f.today) === month,
  );
  return found?.[0] ?? null;
}

function monthOutcome(value: unknown, f: Field): Outcome {
  const text = typeof value === "string" ? value.trim() : "";
  const shaped = isMonthText(text);
  if (f.quoted.length > 0) return quotedMonth(shaped ? text : null, f);
  const month = monthOfWords(text, f.today);
  if (month === null) return unread(text);
  if (shaped && monthTyped(month, f.ownerWords)) return copied(month);
  if (!shaped && saidMonth(text, f.ownerWords)) return monthTyped(month, text) ? copied(month) : worked(month, text);
  const quoted = earlierWords(f, (words) => monthOfWords(words, f.today) === month) ?? monthPhrase(month, f);
  return quoted === null ? unbacked(month) : worked(month, quoted);
}

// The month the quoted words say; a month the model worked out itself must agree with them.
function quotedMonth(shaped: string | null, f: Field): Outcome {
  const [first] = f.quoted;
  const month = monthOfWords(first.words, f.today);
  const agree = f.quoted.every((entry) => monthOfWords(entry.words, f.today) === month);
  if (month === null || !agree || (shaped !== null && shaped !== month)) return unread(first.words);
  return onlyDatedMonth(month, first.words) ? copied(month) : worked(month, first.words);
}

// ---- Days

const WEEKDAY_NAME = `(?:${WEEKDAYS.join("|")})`;
const ORDINAL_DAY = "\\d{1,2}(?:st|nd|rd|th)?";
const FULL_DATES = [
  "\\d{4}-\\d{2}-\\d{2}",
  `${ORDINAL_DAY}(?:\\s+of)?\\s+${MONTH_NAME}\\.?,?\\s+\\d{4}`,
  `${MONTH_NAME}\\.?\\s+(?:the\\s+)?${ORDINAL_DAY},?\\s+\\d{4}`,
  "\\d{1,2}/\\d{1,2}/\\d{4}",
];
const OTHER_DAYS = [
  "today|tomorrow|yesterday",
  `(?:(?:next|last|this)\\s+)?${WEEKDAY_NAME}`,
  "in\\s+\\p{L}+\\s+(?:days?|weeks?)|in\\s+\\d+\\s+(?:days?|weeks?)",
  "(?:\\d+|\\p{L}+)\\s+(?:days?|weeks?)\\s+ago",
  `${ORDINAL_DAY}(?:\\s+of)?\\s+${MONTH_NAME}`,
  `${MONTH_NAME}\\.?\\s+(?:the\\s+)?${ORDINAL_DAY}`,
];

function dayPhrase(day: string, patterns: readonly string[], f: Field): string | null {
  for (const source of patterns) {
    const pattern = new RegExp(`(?<![\\p{L}\\p{N}])(?:${source})(?![\\p{L}\\p{N}])`, "giu");
    const found = [...f.ownerWords.matchAll(pattern)].find((match) => dayOfWords(match[0], f.today) === day);
    if (found !== undefined) return found[0];
  }
  return null;
}

function isFullDate(words: string): boolean {
  return new RegExp(`^(?:${FULL_DATES.join("|")})$`, "i").test(bareDayWords(words));
}

// The words a day value holds: a text, or today's date, weekday and relative shapes.
function dayValueText(value: unknown): string {
  if (typeof value === "string") return value.trim();
  if (!isObject(value)) return "";
  const held = value.date ?? value.weekday ?? value.relative;
  return typeof held === "string" ? held : "";
}

// A bare weekday is read with the "last" or "next" the owner wrote before it.
function withLastOrNext(words: string, f: Field): string {
  const bare = words.trim();
  if (!new RegExp(`^${WEEKDAY_NAME}$`, "i").test(bare)) return words;
  return new RegExp(`(?<!\\p{L})(?:last|next)\\s+${bare}(?!\\p{L})`, "iu").exec(f.ownerWords)?.[0] ?? words;
}

function dayOutcome(value: unknown, f: Field): Outcome {
  if (f.quoted.length > 0) return quotedDay(value, f);
  const text = withLastOrNext(dayValueText(value), f);
  const day = dayOfWords(text, f.today);
  const calendar = isDayText(text) || (isObject(value) && typeof value.date === "string");
  if (day === null) return isObject(value) ? { type: "pass", value } : unread(text);
  if (dayPhrase(day, FULL_DATES, f) !== null) return copied(day);
  if (typeof value === "string" && !calendar && saidWhole(text, f.ownerWords)) return worked(day, text);
  const quoted = earlierWords(f, (words) => dayOfWords(words, f.today) === day) ?? dayPhrase(day, OTHER_DAYS, f);
  if (quoted !== null) return worked(day, quoted);
  // A post's date nobody gave is today's; only words that count from today stand.
  return unbacked(f.subject === "post" && !countsFromToday(text, f.today) ? f.today : day);
}

function quotedDay(value: unknown, f: Field): Outcome {
  const [first, ...rest] = f.quoted.map((entry) => withLastOrNext(entry.words, f));
  const day = dayOfWords(first, f.today);
  const agree = rest.every((words) => dayOfWords(words, f.today) === day);
  const text = dayValueText(value);
  if (day === null || !agree || (isDayText(text) && text !== day)) return unread(first);
  return isFullDate(first) ? copied(day) : worked(day, first);
}

// ---- Currencies

const HELD_WORDS: Record<(typeof SUBSCRIPTION_CURRENCIES)[number], string> = {
  SGD: "(?<!\\p{L})(?:S\\$|SGD(?!\\p{L})|Singapore dollars?(?!\\p{L}))",
  USD: "(?<!\\p{L})(?:US\\$|USD(?!\\p{L})|US dollars?(?!\\p{L}))",
  EUR: "€|(?<!\\p{L})(?:EUR|euros?)(?!\\p{L})",
  GBP: "£|(?<!\\p{L})(?:GBP|pounds?|sterling|quid)(?!\\p{L})",
  MYR: "(?<!\\p{L})(?:RM|MYR|ringgits?)(?!\\p{L})",
  AUD: "(?<!\\p{L})(?:A\\$|AUD(?!\\p{L})|(?:Australian|Aussie) dollars?(?!\\p{L}))",
  JPY: "¥|(?<!\\p{L})(?:JPY|yen)(?!\\p{L})",
};
const DOLLAR_WORDS = /\$|(?<!\p{L})(?:dollars?|bucks?)(?!\p{L})/iu;
const HELD_NAMES = new Set(["dollar", "euro", "pound", "sterling", "quid", "ringgit", "yen"]);

type Named = { code: string; phrase: string };

function heldIn(text: string): Named[] {
  return SUBSCRIPTION_CURRENCIES.flatMap((code) => {
    const found = new RegExp(HELD_WORDS[code], "iu").exec(text);
    return found === null ? [] : [{ code, phrase: found[0] }];
  });
}

// The dollar signs of currencies the site does not hold.
const UNHELD_SIGNS = "(?:HK|NZ|CA|C)\\$";

type Unheld = { codes: Set<string>; names: Set<string>; written: RegExp };

let unheld: Unheld | null = null;

// A sign, or a currency name of two words or more (plural or not) that no held pattern covers as a whole.
function unheldPattern(fullNames: readonly string[]): RegExp {
  const names = [...new Set(fullNames)]
    .filter((name) => name.includes(" ") && !heldIn(name).some((held) => held.phrase.length === name.length))
    .sort((a, b) => b.length - a.length)
    .map((name) => name.split(/\s+/).map(escapeRegExp).join("\\s+"));
  return new RegExp(`(?<!\\p{L})(?:${UNHELD_SIGNS}|(?:${names.join("|")})s?(?!\\p{L}))`, "iu");
}

// The codes the site does not hold, the last word of their currency names, and how a whole name or sign is written.
function unheldCurrencies(): Unheld {
  if (unheld !== null) return unheld;
  const codes = Intl.supportedValuesOf("currency").filter((code) => !(SUBSCRIPTION_CURRENCIES as readonly string[]).includes(code));
  const display = new Intl.DisplayNames("en", { type: "currency" });
  const fullName = (code: string): string => (display.of(code) ?? "").replace(/\(.*\)/, "").trim();
  const names = codes
    .filter((code) => !code.startsWith("X"))
    .map((code) => fullName(code).split(/\s+/).at(-1)?.toLowerCase().replace(/s$/, "") ?? "")
    .filter((name) => /^\p{L}+$/u.test(name) && !HELD_NAMES.has(name));
  unheld = { codes: new Set(codes), names: new Set(names), written: unheldPattern(codes.map(fullName)) };
  return unheld;
}

function isUnheldName(word: string): boolean {
  const lower = word.toLowerCase();
  const { names } = unheldCurrencies();
  return names.has(lower) || names.has(lower.replace(/s$/, ""));
}

// The first word of the text that names a currency the site does not hold.
function unheldIn(text: string): string | null {
  const words: string[] = text.match(/\p{L}+/gu) ?? [];
  return words.find((word) => unheldCurrencies().codes.has(word.toUpperCase()) || isUnheldName(word)) ?? null;
}

// The whole name or sign of a currency the site does not hold, as the text writes it.
function unheldWritten(text: string): string | null {
  return unheldCurrencies().written.exec(text)?.[0] ?? null;
}

// Such a word standing right after a figure; a code only in capitals, so an ordinary word is not one.
function unheldAfterFigure(words: string): string | null {
  let from = 0;
  for (const { text } of numberPhrases(words)) {
    const end = words.indexOf(text, from) + text.length;
    from = end;
    const next = /^\s*(\p{L}+)/u.exec(words.slice(end))?.[1];
    if (next !== undefined && (unheldCurrencies().codes.has(next) || isUnheldName(next))) return next;
  }
  return null;
}

// The words of a currency the site does not hold that stand behind this value, or null.
function unheldCurrency(code: string, backed: boolean, f: Field): string | null {
  for (const { words } of f.quoted) {
    if (unheldWritten(words) !== null || unheldIn(words) !== null) return words;
  }
  // A whole name or sign stands whatever the model sent, before any held word inside it is read.
  const written = unheldWritten(f.ownerWords);
  if (written !== null) return written;
  if (code !== "" && unheldCurrencies().codes.has(code) && wordTyped(code, f.ownerWords)) return code;
  return backed ? null : unheldAfterFigure(f.ownerWords);
}

function currencyOutcome(value: unknown, f: Field): Outcome {
  const code = typeof value === "string" ? value.trim().toUpperCase() : "";
  const names = (words: string): boolean => heldIn(words).some((held) => held.code === code);
  const typed = code !== "" && wordTyped(code, f.ownerWords);
  const held = (SUBSCRIPTION_CURRENCIES as readonly string[]).includes(code);
  const quoted = f.quoted.find((entry) => names(entry.words))?.words ?? earlierWords(f, names);
  const phrase = heldIn(f.ownerWords).find((found) => found.code === code)?.phrase;
  const strange = unheldCurrency(code, held && (typed || quoted !== null || phrase !== undefined), f);
  if (strange !== null) return unread(strange);
  if (value === undefined) return { type: "pass", value };
  // An empty currency beside quoted words that name none was not understood; "$", dollars and bucks mean the default.
  const vague = value === null ? f.quoted.find((entry) => heldIn(entry.words).length === 0 && !DOLLAR_WORDS.test(entry.words)) : undefined;
  if (vague !== undefined) return unread(vague.words);
  if (f.quoted.length > 0 && new Set(f.quoted.flatMap((entry) => heldIn(entry.words).map((found) => found.code))).size > 1) {
    return unread(f.quoted[0].words);
  }
  if (held && typed) return copied(value);
  const given = quoted ?? phrase;
  if (held && given !== undefined) return worked(code, given);
  // The one held currency the owner named stands in for a code the words do not back.
  const named = heldIn(f.ownerWords);
  if (named.length === 1) return worked(named[0].code, named[0].phrase);
  if (code !== "") return unbacked(value);
  return f.quoted.length > 0 ? { type: "dollars" } : { type: "pass", value };
}

// ---- Other choices

export const CURRENT_WORDS = /\b(?:now|present|current|currently|today|ongoing|to date|still)\b/i;

function renewalMonthNamed(words: string): number[] {
  const pattern = new RegExp(`(?<!\\p{L})${MONTH_NAME}(?!\\p{L})`, "giu");
  return [...words.matchAll(pattern)]
    .filter((match) => !isModalMay(words, match.index))
    .map((match) => SHORT_MONTHS.indexOf(match[0].slice(0, 3).toLowerCase()) + 1);
}

// Whether the words say this choice: the billing period, the current job, a renewal month or the word itself.
function saysChoice(words: string, value: unknown, f: Field): boolean {
  if (f.key === "period") return (value === "monthly" ? MONTHLY_WORDS : YEARLY_WORDS).test(words);
  if (f.key === "current") return value === true && CURRENT_WORDS.test(words);
  if (f.key === "month") return renewalMonthNamed(words).includes(Number(value));
  return typeof value === "string" && wordTyped(value, words);
}

function choiceOutcome(value: unknown, f: Field): Outcome {
  if (f.key === "current" && value !== true) return { type: "pass", value };
  const month = f.key === "month";
  const other = f.quoted.find((entry) => month && renewalMonthNamed(entry.words).some((named) => named !== value));
  if (other !== undefined) return unread(other.words);
  const typed = typedBySuggest(value, f) ?? saysChoice(f.ownerWords, value, f);
  if (typed) return copied(value);
  const quoted = f.quoted[0]?.words ?? earlierWords(f, (words) => saysChoice(words, value, f));
  return quoted === null ? unbacked(value) : worked(value, quoted);
}

// ---- Names, exact copies and targets

// The quoted words that may stand in for a value they do not spell out.
function ownWords(f: Field): string | undefined {
  const named = f.listItem ? f.quoted.find((entry) => entry.value !== undefined && entry.value !== null) : f.quoted[0];
  return named?.words;
}

// Whether the value stands in the owner's words as today's typed test reads it.
function standsTyped(value: string, f: Field): boolean {
  const { compare } = f;
  if (compare !== undefined) return compare(f.ownerWords).includes(compare(value));
  return typedBySuggest(value, f) ?? typedIn(f.ownerWords)(value);
}

// Whether a typed word stands for a word of the value only as a short form of scattered letters ("at" for "Architect").
function onlyScattered(typed: string, value: string): boolean {
  const fits = value.split(/\s+/).map((word) => wordFit(typed, word));
  return fits.includes("weak") && !fits.includes("strong") && !fits.includes("same");
}

// The words of the owner's whole message that back a name. Scattered letters count only in quoted words, which say what
// they stand for; elsewhere an ordinary word would back an invented name. Quoted words that hold only part of the name are
// read first, and then are the words of the mark.
function searchedName(value: string, ownerWords: string, f: Field): string | null {
  const parts = f.quoted.map((entry) => ({ words: entry.words, typed: entry.words.split(/\s+/) }));
  for (const { words, typed } of [...parts, { words: "", typed: [] as string[] }]) {
    const found = backsName(value, `${words} ${ownerWords}`);
    if (found === null) continue;
    const used = found === "" ? [] : found.split(" ");
    const quotedUsed = used.filter((word) => typed.includes(word));
    if (used.some((word) => !typed.includes(word) && onlyScattered(word, value))) continue;
    if (words === "") return found;
    if (quotedUsed.length > 0) return words;
  }
  return null;
}

function nameOutcome(value: unknown, f: Field): Outcome {
  if (typeof value !== "string") return { type: "pass", value };
  if (standsTyped(value, f)) return copied(value);
  const compare = f.compare ?? ((text: string) => text);
  const backs = (words: string): string | null => backsName(compare(value), compare(words));
  const quoted = f.quoted.find((entry) => backs(entry.words) !== null)?.words ?? earlierWords(f, (words) => backs(words) !== null);
  // A name the assistant may word itself is not searched for in the owner's words.
  const searched = f.policy === "judgement" ? null : searchedName(compare(value), compare(f.ownerWords), f);
  // Quoted words that hold the whole value leave nothing worked out.
  const found = quoted === null ? searched : backs(quoted) === "" ? "" : quoted;
  if (found === "") return f.policy === "worded" ? { type: "suggested", value } : copied(value);
  if (found !== null) return worked(value, found);
  const own = ownWords(f);
  return own === undefined || f.policy === "judgement" ? unbacked(value) : copied(own);
}

function exactOutcome(value: unknown, f: Field): Outcome {
  return typeof value === "string" && f.ownerWords.includes(value.trim()) ? copied(value) : unbacked(value);
}

// A stored record is named by the owner's own words, or by the words the reply quoted.
function targetOutcome(value: unknown, f: Field): Outcome {
  if (typeof value !== "string") return { type: "pass", value };
  if (standsTyped(value, f)) return copied(value);
  const own = ownWords(f);
  return own === undefined ? unbacked(value) : copied(own);
}

// Drafted text is checked by the draft check; here it is only marked as suggested.
function draftedOutcome(value: unknown, f: Field): Outcome {
  return typedBySuggest(value, f) === false ? { type: "suggested", value } : { type: "pass", value };
}

type FactReader = (value: unknown, f: Field) => Outcome;

export const FACT_READERS: Record<FactKind, FactReader> = {
  number: numberOutcome,
  choice: (value, f) => (f.key === "currency" ? currencyOutcome(value, f) : choiceOutcome(value, f)),
  month: monthOutcome,
  day: dayOutcome,
  name: nameOutcome,
  exact: exactOutcome,
  drafted: draftedOutcome,
  target: targetOutcome,
  plain: (value) => ({ type: "pass", value }),
};

const isBlank = (value: unknown): boolean =>
  value === null || (typeof value === "string" && value.trim() === "") || (Array.isArray(value) && value.length === 0);

function outcomeOf(kind: FactKind, value: unknown, f: Field): Outcome {
  // A currency is looked at even when the reply names none: the owner may have named one the site does not hold.
  if (f.key === "currency" && kind === "choice") return FACT_READERS.choice(value, f);
  if (value === undefined) return { type: "pass", value };
  // Words the reply quoted beside an empty value were said but not understood.
  if (value === null && f.quoted.length > 0) return unread(f.quoted[0].words);
  return isBlank(value) ? { type: "pass", value } : FACT_READERS[kind](value, f);
}

// ---- What happens to one outcome

type Part = { worked: WorkedMark[]; suggested: string[]; absent: string[]; unread: { key: string; words: string }[] };
type Kept = Part & { keep: boolean; value: unknown };
type Place = { row: string; change: boolean; item?: string };

const nothing = (): Part => ({ worked: [], suggested: [], absent: [], unread: [] });
const kept = (value: unknown, part: Partial<Part> = {}): Kept => ({ ...nothing(), ...part, keep: true, value });
const dropped = (part: Partial<Part>): Kept => ({ ...nothing(), ...part, keep: false, value: undefined });

// What an unbacked value becomes, by the policy of its field.
function settle(value: unknown, f: Field, change: boolean): Kept {
  if (f.subject === "task" && f.key === "repeats") return kept(value);
  const absent = dropped({ absent: [f.policyKey] });
  if (change && !(f.subject === "task" && f.policy === "judgement")) return absent;
  if (f.subject === "subscriptions" && f.key === "period" && (value !== "monthly" || YEARLY_WORDS.test(f.ownerWords))) return absent;
  if (f.policy === "judgement") return kept(value, { suggested: [f.policyKey] });
  if (f.policy !== "default") return absent;
  const fallback = f.key === "currency" ? "SGD" : f.key === "month" ? (monthOfWords("this month", f.today) ?? value) : value;
  return kept(fallback, { suggested: [f.policyKey] });
}

function apply(outcome: Outcome, f: Field, place: Place): Kept {
  switch (outcome.type) {
    case "unread":
      return dropped({ unread: [{ key: f.policyKey, words: outcome.words }] });
    case "unbacked":
      return settle(outcome.value, f, place.change);
    case "dollars":
      // In a change of an entry they change no currency; in a new one they take the default.
      return place.change ? dropped({}) : settle("SGD", f, false);
    case "suggested":
      return kept(outcome.value, { suggested: [f.policyKey] });
    case "worked": {
      const mark = { key: place.row, words: outcome.words };
      return kept(outcome.value, { worked: [place.item === undefined ? mark : { ...mark, value: place.item }] });
    }
    default:
      return kept(outcome.value);
  }
}

// ---- The walk over the declared fields

export type ReadFactsInput = {
  facts: FactRecord;
  values: Readonly<Record<string, unknown>>;
  from: readonly FromEntry[];
  earlier: readonly FromEntry[];
  ownerWords: string;
  today: string;
  subject: SuggestSubject;
};

export type ReadFactsResult = Part & { values: Record<string, unknown> };

type Declared = Exclude<FactDecl, FactKind>;

const isDeclared = (entry: FactDecl | FactRecord): entry is FactDecl => typeof entry === "string" || typeof entry.fact === "string";

function merge(parts: readonly Part[]): Part {
  return {
    worked: parts.flatMap((part) => part.worked),
    suggested: [...new Set(parts.flatMap((part) => part.suggested))],
    absent: [...new Set(parts.flatMap((part) => part.absent))],
    unread: parts.flatMap((part) => part.unread),
  };
}

// A range or a vague amount is the owner's even where it stops inside a longer figure ("five or six" of "five or six
// thousand"), so it is reported as not understood and not ignored.
function saidNumber(words: string, ownerWords: string): boolean {
  const read = readNumber(words);
  if (read?.kind === "range" || read?.kind === "vague") return wordTyped(normalise(words), normalise(ownerWords));
  return saidWhole(words, ownerWords);
}

// The entries of this field (and of this item of it) whose words are the owner's.
function entriesFor(
  entries: readonly FromEntry[],
  key: string,
  value: unknown,
  said: (words: string, ownerWords: string) => boolean,
  input: ReadFactsInput,
): FromEntry[] {
  return entries.filter(
    (entry) =>
      entry.field === key &&
      entry.words.trim() !== "" &&
      said(entry.words, input.ownerWords) &&
      (entry.value === undefined || entry.value === null || normalise(String(entry.value)) === normalise(String(value))),
  );
}

function fieldOf(key: string, declared: Declared, value: unknown, listItem: boolean, input: ReadFactsInput): Field {
  const policies = SUGGEST_FIELDS[input.subject];
  const row = declared.row ?? key;
  const policyKey = Object.hasOwn(policies, key) || !Object.hasOwn(policies, row) ? key : row;
  // A month of a date, or a renewal month.
  const month = declared.fact === "month" || (declared.fact === "choice" && key === "month");
  const said = month ? saidMonth : declared.fact === "number" ? saidNumber : saidWhole;
  return {
    key,
    listItem,
    policyKey,
    policy: Object.hasOwn(policies, policyKey) ? policies[policyKey] : undefined,
    subject: input.subject,
    ownerWords: input.ownerWords,
    today: input.today,
    compare: declared.compare,
    quoted: entriesFor(input.from, key, value, said, input),
    earlier: entriesFor(input.earlier, key, value, said, input),
  };
}

function readOne(key: string, declared: Declared, value: unknown, change: boolean, input: ReadFactsInput, item?: string): Kept {
  const f = fieldOf(key, declared, value, item !== undefined, input);
  return apply(outcomeOf(declared.fact, value, f), f, { row: declared.row ?? key, change, item });
}

// A field's value, or each item of it when it is a list of texts.
function readField(key: string, decl: FactDecl, value: unknown, change: boolean, input: ReadFactsInput): Kept {
  const declared: Declared = typeof decl === "string" ? { fact: decl } : decl;
  const list = Array.isArray(value) && value.length > 0 && value.every(isString) && declared.fact !== "drafted" && declared.fact !== "plain";
  if (!list) return readOne(key, declared, value, change, input);
  const items = (value as string[]).map((item) => readOne(key, declared, item, change, input, item));
  const left = items.filter((item) => item.keep).map((item) => item.value);
  return { ...merge(items), keep: left.length > 0, value: left };
}

function readNested(record: FactRecord, value: unknown, change: boolean, input: ReadFactsInput): Kept {
  if (Array.isArray(value)) {
    const items = value.map((item) => readNested(record, item, change, input));
    return { ...merge(items), keep: true, value: items.map((item) => item.value) };
  }
  if (!isObject(value)) return kept(value);
  const read = walk(record, value, change, input);
  return { ...read, keep: true, value: read.values };
}

function readEntry(key: string, entry: FactDecl | FactRecord, value: unknown, change: boolean, input: ReadFactsInput): Kept {
  if (isDeclared(entry)) return readField(key, entry, value, change, input);
  // What stands under `set` changes an existing entry.
  return readNested(entry, value, change || key === "set", input);
}

function walk(facts: FactRecord, values: Readonly<Record<string, unknown>>, change: boolean, input: ReadFactsInput): ReadFactsResult {
  const read = Object.entries(facts).map(([key, entry]) => ({ key, ...readEntry(key, entry, values[key], change, input) }));
  const next = new Map(Object.entries(values));
  for (const field of read) {
    if (!field.keep) next.delete(field.key);
    else if (field.value !== undefined) next.set(field.key, field.value);
  }
  return { ...merge(read), values: Object.fromEntries(next) };
}

export function readFacts(input: ReadFactsInput): ReadFactsResult {
  return walk(input.facts, input.values, false, input);
}

// ---- A post's and a note's reply

export function readSubjectFacts(subject: SuggestSubject, facts: FactRecord, values: Record<string, unknown>, heard: Heard): ReadFactsResult {
  const { instruction: ownerWords, today, from, earlier } = heard;
  return readFacts({ facts, values, from, earlier, ownerWords, today, subject });
}

// A title is the assistant's to word, so the shared rule does not search the owner's words for it. One the reply quoted
// words for, spelled out from a typo or a short form, is still marked with them. Each of its words stands whole in the
// instruction or is backed by the quoted words: nothing else the owner wrote backs one loosely.
export function titleMark(title: string, heard: Pick<Heard, "instruction" | "from">): WorkedMark | null {
  const entry = heard.from.find((item) => item.field === "title" && item.words.trim() !== "" && saidWhole(item.words, heard.instruction));
  if (entry === undefined) return null;
  const rest = wordsOf(title).filter((word) => !saidWhole(word, heard.instruction));
  return rest.length > 0 && backsName(rest.join(" "), entry.words) !== null ? { key: "title", words: entry.words } : null;
}
