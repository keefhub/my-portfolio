import { currentSpendingMonth } from "./spending";
import { escapeRegExp } from "./assistantSuggest";
import { MONTH_NAMES } from "./subscriptions";

// How the assistant reads and shows a month the owner typed. Relative imports only, so plain Node can load it.

function monthNumber(word: string): number | null {
  const lower = word.toLowerCase();
  if (/^\d{1,2}$/.test(lower)) {
    const number = Number(lower);
    return number >= 1 && number <= 12 ? number : null;
  }
  if (lower.length < 3) return null;
  const index = MONTH_NAMES.findIndex((name) => {
    const full = name.toLowerCase();
    return full === lower || full.slice(0, 3) === lower;
  });
  return index === -1 ? null : index + 1;
}

const pad = (number: number): string => String(number).padStart(2, "0");

// "YYYY-MM" for a month name, three-letter name, 1 to 12, `YYYY-MM` or a name followed by a four-digit year; null otherwise.
// Without a year it is the most recent such month up to the current Singapore month; with a year, that month.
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
    return number === null ? null : `${withYear[2]}-${pad(number)}`;
  }
  const number = /^[\p{L}\d]+$/u.test(text) ? monthNumber(text) : null;
  if (number === null) return null;
  const current = currentSpendingMonth(today);
  const year = Number(current.slice(0, 4));
  const currentNumber = Number(current.slice(5, 7));
  return `${number <= currentNumber ? year : year - 1}-${pad(number)}`;
}

// The number tokens of the instruction (a leading minus, digits with commas and decimals; commas dropped).
export function numberTokens(instruction: string): number[] {
  const found = instruction.match(/-?\d[\d,]*(?:\.\d+)?/g) ?? [];
  return found.map((token) => Number(token.replace(/,/g, "")));
}

// Whether the word is a whole word of the instruction, ignoring capitals.
export function wordTyped(value: string, instruction: string): boolean {
  const word = value.trim();
  if (word === "") return false;
  return new RegExp(`(?<![\\p{L}\\p{N}])${escapeRegExp(word)}(?![\\p{L}\\p{N}])`, "iu").test(instruction);
}

// Whether the month word is a whole word of the instruction, ignoring capitals.
export function monthWordTyped(value: string, instruction: string): boolean {
  return wordTyped(value, instruction);
}

// "2026-11" -> "November 2026"
export function monthText(month: string): string {
  const number = Number(month.slice(5, 7));
  return `${MONTH_NAMES[number - 1] ?? ""} ${month.slice(0, 4)}`;
}
