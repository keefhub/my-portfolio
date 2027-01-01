import { MONTH_NAMES_SHORT, todayUtc } from "./calendar";

const MONTH_SHAPE = /^[1-9]\d{3}-(0[1-9]|1[0-2])$/;
const MIN_YEAR = 1000;
const MAX_YEAR = 9999;

export function isMonthText(text: string): boolean {
  return MONTH_SHAPE.test(text);
}

export function currentMonthUtc(now: Date = new Date()): string {
  return todayUtc(now).slice(0, 7);
}

export function formatMonth(month: string): string {
  if (!isMonthText(month)) return "";
  return `${MONTH_NAMES_SHORT[Number(month.slice(5, 7)) - 1]} ${month.slice(0, 4)}`;
}

export function monthLabel(month: string): string {
  if (!isMonthText(month)) return "";
  return MONTH_NAMES_SHORT[Number(month.slice(5, 7)) - 1];
}

export function monthYear(month: string): number {
  return isMonthText(month) ? Number(month.slice(0, 4)) : 0;
}

function textOf(year: number, month: number): string {
  return `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}`;
}

export function shiftMonthText(month: string, months: number): string {
  if (!isMonthText(month)) return month;
  const index = Number(month.slice(0, 4)) * 12 + (Number(month.slice(5, 7)) - 1) + months;
  const year = Math.floor(index / 12);
  if (year < MIN_YEAR || year > MAX_YEAR) return month;
  return textOf(year, index - year * 12 + 1);
}

export function monthsOfYear(year: number): string[] {
  if (!Number.isInteger(year) || year < MIN_YEAR || year > MAX_YEAR) return [];
  const out: string[] = [];
  for (let m = 1; m <= 12; m += 1) out.push(textOf(year, m));
  return out;
}
