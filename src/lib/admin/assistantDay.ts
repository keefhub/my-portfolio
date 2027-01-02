import { readNumber } from "./assistantNumbers";
import { isDayText, shiftDay } from "./calendar";

// How the assistant reads a day the owner typed, counting from today in Singapore. Relative imports only, so plain
// Node can load it.

export const WEEKDAYS = ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"] as const;
export type Weekday = (typeof WEEKDAYS)[number];

// 0 = Sunday, from the UTC parts of the day text.
export function dayOfWeek(day: string): number {
  return new Date(Date.UTC(Number(day.slice(0, 4)), Number(day.slice(5, 7)) - 1, Number(day.slice(8, 10)))).getUTCDay();
}

const SUNDAY_FIRST: readonly Weekday[] = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];

// The day 1 to 7 days after `today` that has the weekday (the weekday of `today` itself gives a week later).
export function resolveWeekday(today: string, weekday: Weekday): string {
  const ahead = (SUNDAY_FIRST.indexOf(weekday) - dayOfWeek(today) + 7) % 7;
  return shiftDay(today, ahead === 0 ? 7 : ahead);
}

// The most recent day before `today` that has the weekday.
function lastWeekday(today: string, weekday: Weekday): string {
  const back = (dayOfWeek(today) - SUNDAY_FIRST.indexOf(weekday) + 7) % 7;
  return shiftDay(today, back === 0 ? -7 : -back);
}

const MONTHS = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"];
const MOST_DAYS = 100000;

function monthNumber(word: string): number | null {
  const index = MONTHS.findIndex((name) => name === word || name.slice(0, 3) === word || (name === "september" && word === "sept"));
  return index === -1 ? null : index + 1;
}

function dayText(year: number, month: number, day: number): string | null {
  const text = `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
  return isDayText(text) ? text : null;
}

const timeOf = (day: string): number => Date.parse(`${day}T00:00:00Z`);

// A day and month without a year: the nearest such date to today, the later one on a tie.
function nearest(today: string, month: number, day: number): string | null {
  const year = Number(today.slice(0, 4));
  const distance = (text: string): number => Math.abs(timeOf(text) - timeOf(today));
  const found = [year + 1, year, year - 1].map((candidate) => dayText(candidate, month, day)).filter((text) => text !== null);
  return found.reduce<string | null>((best, text) => (best === null || distance(text) < distance(best) ? text : best), null);
}

// "in N days or weeks" and "N days or weeks ago".
function countedDay(text: string, today: string): string | null {
  const match = /^(?:in (.+?) (day|week)s?|(.+?) (day|week)s? ago)$/.exec(text);
  if (match === null) return null;
  const words = match[1] ?? match[3];
  const read = words === "a" || words === "an" ? { kind: "value" as const, value: 1 } : readNumber(words);
  if (read?.kind !== "value" || !Number.isInteger(read.value) || read.value < 0 || read.value > MOST_DAYS) return null;
  const days = read.value * ((match[2] ?? match[4]) === "week" ? 7 : 1);
  return shiftDay(today, match[1] === undefined ? -days : days);
}

function writtenDay(text: string, today: string): string | null {
  const dayFirst = /^(\d{1,2})(?:st|nd|rd|th)?(?: of)? (\p{L}+)\.?(?:,? (\d{4}))?$/u.exec(text);
  const monthFirst = /^(\p{L}+)\.? (\d{1,2})(?:st|nd|rd|th)?(?:,? (\d{4}))?$/u.exec(text);
  const parts =
    dayFirst !== null
      ? { day: dayFirst[1], month: dayFirst[2], year: dayFirst[3] }
      : monthFirst !== null
        ? { day: monthFirst[2], month: monthFirst[1], year: monthFirst[3] }
        : null;
  if (parts === null) return null;
  const month = monthNumber(parts.month);
  if (month === null) return null;
  return parts.year === undefined ? nearest(today, month, Number(parts.day)) : dayText(Number(parts.year), month, Number(parts.day));
}

// "YYYY-MM-DD" for the day the words say, or null when they say none or an impossible one.
export function dayOfWords(words: string, today: string): string | null {
  const text = words
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim()
    .replace(/[.,!?]+$/, "")
    .replace(/^(?:(?:on|by|due) )+/, "");
  if (text === "today") return today;
  if (text === "tomorrow") return shiftDay(today, 1);
  if (text === "yesterday") return shiftDay(today, -1);
  const named = /^(?:(next|last) )?(\p{L}+)$/u.exec(text);
  const weekday = WEEKDAYS.find((name) => name === named?.[2]);
  if (weekday !== undefined) return named?.[1] === "last" ? lastWeekday(today, weekday) : resolveWeekday(today, weekday);
  if (isDayText(text)) return text;
  const slashed = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(text);
  if (slashed !== null) return dayText(Number(slashed[3]), Number(slashed[2]), Number(slashed[1]));
  return countedDay(text, today) ?? writtenDay(text, today);
}
