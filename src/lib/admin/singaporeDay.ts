// The Singapore calendar day (YYYY-MM-DD) of an instant. Singapore is a fixed 8 hours ahead of UTC with no
// daylight saving, so adding 8 hours and reading the UTC date is exact. The one shared helper of the task board.
export function singaporeDay(now: Date): string {
  return new Date(now.getTime() + 8 * 3600 * 1000).toISOString().slice(0, 10);
}
