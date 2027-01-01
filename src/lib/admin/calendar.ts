export const MONTH_NAMES_SHORT: readonly string[] = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
];

export const WEEKDAYS_MONDAY_FIRST: readonly string[] = ["Mo", "Tu", "We", "Th", "Fr", "Sa", "Su"];

const DAY_SHAPE = /^[1-9]\d{3}-\d{2}-\d{2}$/;
const MIN_YEAR = 1000;
const MAX_YEAR = 9999;
const DAY_MS = 86400000;

function pad(value: number, width: number): string {
  return String(value).padStart(width, "0");
}

function isLeapYear(year: number): boolean {
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
}

function daysInMonth(year: number, month: number): number {
  if (month === 2) return isLeapYear(year) ? 29 : 28;
  return [4, 6, 9, 11].includes(month) ? 30 : 31;
}

function partsOf(text: string): { year: number; month: number; day: number } | null {
  if (!isDayText(text)) return null;
  return {
    year: Number(text.slice(0, 4)),
    month: Number(text.slice(5, 7)),
    day: Number(text.slice(8, 10)),
  };
}

function textOf(year: number, month: number, day: number): string {
  return `${pad(year, 4)}-${pad(month, 2)}-${pad(day, 2)}`;
}

export function todayUtc(now: Date = new Date()): string {
  return textOf(now.getUTCFullYear(), now.getUTCMonth() + 1, now.getUTCDate());
}

export function isDayText(text: string): boolean {
  if (!DAY_SHAPE.test(text)) return false;
  const year = Number(text.slice(0, 4));
  const month = Number(text.slice(5, 7));
  const day = Number(text.slice(8, 10));
  if (month < 1 || month > 12 || day < 1) return false;
  return day <= daysInMonth(year, month);
}

export function formatDay(iso: string): string {
  const p = partsOf(iso);
  if (p === null) return "";
  return `${p.day} ${MONTH_NAMES_SHORT[p.month - 1]} ${p.year}`;
}

export function monthTitle(iso: string): string {
  const p = partsOf(iso);
  if (p === null) return "";
  return `${MONTH_NAMES_SHORT[p.month - 1]} ${p.year}`;
}

export function shiftDay(iso: string, n: number): string {
  const p = partsOf(iso);
  if (p === null) return iso;
  const moved = new Date(Date.UTC(p.year, p.month - 1, p.day) + n * DAY_MS);
  const year = moved.getUTCFullYear();
  if (year < MIN_YEAR || year > MAX_YEAR) return iso;
  return textOf(year, moved.getUTCMonth() + 1, moved.getUTCDate());
}

export function shiftMonth(iso: string, n: number): string {
  const p = partsOf(iso);
  if (p === null) return iso;
  const index = p.year * 12 + (p.month - 1) + n;
  const year = Math.floor(index / 12);
  const month = (index - year * 12) + 1;
  if (year < MIN_YEAR || year > MAX_YEAR) return iso;
  return textOf(year, month, Math.min(p.day, daysInMonth(year, month)));
}

export function shiftYear(iso: string, n: number): string {
  return shiftMonth(iso, 12 * n);
}

export function monthCells(iso: string): string[] {
  const p = partsOf(iso);
  if (p === null) return [];
  const first = new Date(Date.UTC(p.year, p.month - 1, 1));
  const offset = (first.getUTCDay() + 6) % 7;
  const start = first.getTime() - offset * DAY_MS;
  const cells: string[] = [];
  for (let i = 0; i < 42; i += 1) {
    const d = new Date(start + i * DAY_MS);
    cells.push(textOf(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate()));
  }
  return cells;
}
