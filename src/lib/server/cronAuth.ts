import "server-only";
import { createHash, timingSafeEqual } from "node:crypto";
import { bearerOf, secretOf } from "@/lib/admin/dailyReminder";

const digest = (text: string): Buffer => createHash("sha256").update(text).digest();

// True only for a request that carries the scheduler's secret as a bearer token.
export function isScheduler(request: Request): boolean {
  const secret = secretOf(process.env.CRON_SECRET);
  if (secret === null) return false;
  const given = bearerOf(request.headers.get("authorization"));
  if (given === null) return false;
  return timingSafeEqual(digest(given), digest(secret));
}
