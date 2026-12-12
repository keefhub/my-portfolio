import { formatDay, shiftDay } from "./calendar";
import type { Subscription } from "./subscriptions";

export const COMING_UP_DAYS = 7;
export const COMING_UP_TEXT = "Coming up soon";

function monthLength(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

function pad(n: number, width: number): string {
  return String(n).padStart(width, "0");
}

function dayText(year: number, month: number, day: number): string {
  return `${pad(year, 4)}-${pad(month, 2)}-${pad(Math.min(day, monthLength(year, month)), 2)}`;
}

export function nextRenewal(
  subscription: Pick<Subscription, "period" | "day" | "month">,
  today: string,
): string {
  const year = Number(today.slice(0, 4));
  const todayMonth = Number(today.slice(5, 7));
  if (subscription.period === "yearly") {
    const month = subscription.month ?? 1;
    const thisYear = dayText(year, month, subscription.day);
    return thisYear >= today ? thisYear : dayText(year + 1, month, subscription.day);
  }
  const thisMonth = dayText(year, todayMonth, subscription.day);
  if (thisMonth >= today) return thisMonth;
  return todayMonth === 12
    ? dayText(year + 1, 1, subscription.day)
    : dayText(year, todayMonth + 1, subscription.day);
}

export function isComingUp(next: string, today: string): boolean {
  return today <= next && next <= shiftDay(today, COMING_UP_DAYS);
}

export function renewalDateText(next: string): string {
  return "Renews " + formatDay(next);
}
