import { wordsOf } from "./assistantText";
import { currentSpendingMonth } from "./spending";
import { MONTH_NAMES } from "./subscriptions";

// How the assistant reads and shows a month the owner typed. Relative imports only, so plain Node can load it.

function monthNumber(word: string): number | null {
  const lower = word.toLowerCase();
  if (/^\d{1,2}$/.test(lower)) {
    const number = Number(lower);
    return number >= 1 && number <= 12 ? number : null;
  }
  return monthNameNumber(lower);
}

// 1 to 12 for a month's name, in full, in three letters or as "sept".
export function monthNameNumber(word: string): number | null {
  const lower = word.toLowerCase();
  const index = MONTH_NAMES.findIndex((name) => {
    const full = name.toLowerCase();
    return full === lower || full.slice(0, 3) === lower || (full === "september" && lower === "sept");
  });
  return index === -1 ? null : index + 1;
}

const pad = (number: number): string => String(number).padStart(2, "0");

// "YYYY-MM" for a month name, three-letter name, 1 to 12, `YYYY-MM` or a name followed by a four-digit year; else for
// the one month a phrase names ("this month", "last month", "last March", "March last year", "Mar 25", "since March
// 2025"); null otherwise. Without a year it is the most recent such month up to the current Singapore month.
export function monthOfWords(value: string, today: string): string | null {
  const text = value.trim();
  const iso = /^(\d{4})-(\d{2})$/.exec(text);
  if (iso !== null) {
    const number = Number(iso[2]);
    return number >= 1 && number <= 12 ? text : null;
  }
  const withYear = /^(\p{L}+)\s+(\d{4})$/u.exec(text);
  if (withYear !== null) {
    const number = monthNumber(withYear[1]);
    if (number !== null) return `${withYear[2]}-${pad(number)}`;
  }
  const number = /^[\p{L}\d]+$/u.test(text) ? monthNumber(text) : null;
  return number === null ? monthInPhrase(text, today) : recentMonth(number, today, true);
}

// The latest month of this number before the current Singapore month, or up to it when `orCurrent`.
function recentMonth(number: number, today: string, orCurrent: boolean): string {
  const current = currentSpendingMonth(today);
  const year = Number(current.slice(0, 4));
  const currentNumber = Number(current.slice(5, 7));
  const thisYear = number < currentNumber || (orCurrent && number === currentNumber);
  return `${thisYear ? year : year - 1}-${pad(number)}`;
}

// The one month named inside a phrase; null when there is none, there are two, or the phrase points elsewhere.
function monthInPhrase(phrase: string, today: string): string | null {
  const words = wordsOf(phrase.toLowerCase());
  if (words.some((word) => word === "next" || word === "before" || word === "after")) return null;
  const mentions = words.flatMap((word, at) => {
    if (word === "month") return words[at - 1] === "this" || words[at - 1] === "last" ? [at] : [];
    return /^\p{L}+$/u.test(word) && monthNumber(word) !== null ? [at] : [];
  });
  if (mentions.length !== 1) return null;
  const [at] = mentions;
  const current = currentSpendingMonth(today);
  const year = Number(current.slice(0, 4));
  const number = monthNumber(words[at]);
  if (number === null) {
    if (words[at - 1] === "this") return current;
    const previous = Number(current.slice(5, 7)) - 1;
    return previous === 0 ? `${year - 1}-12` : `${year}-${pad(previous)}`;
  }
  const rest = words.slice(at + 1);
  if (rest[0] === "of") rest.shift();
  if (/^\d{4}$/.test(rest[0] ?? "")) return `${rest[0]}-${pad(number)}`;
  if (/^\d{2}$/.test(rest[0] ?? "")) return `20${rest[0]}-${pad(number)}`;
  if (rest[1] === "year" && rest[0] === "last") return `${year - 1}-${pad(number)}`;
  if (rest[1] === "year" && rest[0] === "this") return `${year}-${pad(number)}`;
  return recentMonth(number, today, words[at - 1] !== "last");
}

// "2026-11" -> "November 2026"
export function monthText(month: string): string {
  const number = Number(month.slice(5, 7));
  return `${MONTH_NAMES[number - 1] ?? ""} ${month.slice(0, 4)}`;
}
