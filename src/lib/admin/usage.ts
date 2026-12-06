export type UsageCount = { today: number; month: number };
export type UsageFigures = { questions: UsageCount; study: UsageCount };

export const USAGE_LABELS = {
  questionsToday: "Questions today (UTC)",
  questionsMonth: "Questions this month (UTC)",
  studyToday: "Study requests today (UTC)",
  studyMonth: "Study requests this month (UTC)",
} as const;

export const USAGE_MESSAGES = {
  loadFailed: "Usage could not be loaded.",
  loading: "Loading usage…",
} as const;

export function figureText(label: string, value: number): string {
  return label + ": " + String(value);
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function hasOnlyKeys(value: Record<string, unknown>, keys: string[]): boolean {
  const own = Object.keys(value);
  return own.length === keys.length && keys.every((key) => own.includes(key));
}

function isCount(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
}

function parseCount(value: unknown): UsageCount | null {
  if (!isObject(value) || !hasOnlyKeys(value, ["today", "month"])) return null;
  if (!isCount(value.today) || !isCount(value.month)) return null;
  return { today: value.today, month: value.month };
}

export function parseUsage(body: unknown): UsageFigures | null {
  if (!isObject(body) || !hasOnlyKeys(body, ["questions", "study"])) return null;
  const questions = parseCount(body.questions);
  const study = parseCount(body.study);
  if (questions === null || study === null) return null;
  return { questions, study };
}
