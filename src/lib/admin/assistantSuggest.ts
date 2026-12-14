import { normalise } from "./assistantText";
import { isObject, type Guard } from "./wire";

// Which proposal keys the owner did not state. Client-safe: no server code, no network.
export type FieldPolicy = "judgement" | "worded" | "fact" | "needed-fact" | "rule";
export type SuggestSubject = "task" | "experience" | "projects" | "tech-stack" | "certifications" | "profile" | "post" | "note" | "subscriptions";

export const SUGGEST_FIELDS: { [S in SuggestSubject]: Record<string, FieldPolicy> } = {
  experience: {
    title: "needed-fact",
    company: "needed-fact",
    start: "needed-fact",
    end: "fact",
    current: "fact",
    description: "judgement",
    details: "judgement",
  },
  projects: {
    title: "needed-fact",
    description: "judgement",
    tech: "judgement",
    github: "fact",
    demo: "fact",
  },
  "tech-stack": {
    category: "needed-fact",
    tools: "judgement",
  },
  certifications: {
    name: "fact",
    link: "fact",
    badge: "fact",
  },
  profile: {
    name: "needed-fact",
    headline: "judgement",
    about: "judgement",
    email: "needed-fact",
    resumeLink: "needed-fact",
    socialLinks: "needed-fact",
  },
  post: {
    title: "judgement",
    slug: "judgement",
    excerpt: "judgement",
    tags: "judgement",
    date: "judgement",
    body: "judgement",
    status: "rule",
    coverImage: "fact",
  },
  note: {
    title: "judgement",
    course: "needed-fact",
    text: "judgement",
  },
  subscriptions: {
    name: "worded",
    price: "needed-fact",
    currency: "needed-fact",
    period: "judgement",
    day: "needed-fact",
    month: "needed-fact",
  },
  task: {
    title: "fact",
    description: "judgement",
    priority: "judgement",
    points: "judgement",
    dueDate: "judgement",
    tags: "judgement",
    checklist: "judgement",
  },
};

export type RawDue = null | { date: string } | { weekday: string } | { relative: string };
export type SuggestValue = string | number | null | undefined | readonly string[] | RawDue;

const TOKEN = /^[\p{L}\p{N}_-]+$/u;

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function standsAsWord(token: string, words: string): boolean {
  return new RegExp("(?<![\\p{L}\\p{N}])" + escapeRegExp(token) + "(?![\\p{L}\\p{N}])", "iu").test(words);
}

function stringTyped(value: string, words: string): boolean {
  const trimmed = value.trim();
  if (TOKEN.test(trimmed)) return standsAsWord(trimmed, words);
  return normalise(words).includes(normalise(value));
}

function isRawDue(value: unknown): value is Exclude<RawDue, null> {
  return isObject(value);
}

function filled(value: SuggestValue): boolean {
  if (value === null || value === undefined) return false;
  if (typeof value === "string") return value.trim() !== "";
  if (typeof value === "number") return true;
  if (Array.isArray(value)) return value.length > 0;
  return true;
}

function typed(value: SuggestValue, words: string): boolean {
  if (value === null || value === undefined) return false;
  if (typeof value === "number") return new RegExp("(?<!\\d)" + String(value) + "(?!\\d)").test(words);
  if (typeof value === "string") return stringTyped(value, words);
  if (Array.isArray(value)) return (value as readonly string[]).every((item) => stringTyped(item, words));
  if (isRawDue(value)) {
    const due = value as Record<string, unknown>;
    if (typeof due.date === "string") return words.toLowerCase().includes(due.date.toLowerCase());
    if (typeof due.weekday === "string") return standsAsWord(due.weekday, words);
    if (typeof due.relative === "string") return standsAsWord(due.relative, words);
  }
  return false;
}

function collapse(text: string): string {
  return text.replace(/\s+/g, " ").trim();
}

// Exact capitals, whole-word, white space collapsed.
function wordedTyped(value: string, words: string): boolean {
  const wanted = collapse(value);
  if (wanted === "") return false;
  return new RegExp("(?<![\\p{L}\\p{N}])" + escapeRegExp(wanted) + "(?![\\p{L}\\p{N}])", "u").test(collapse(words));
}

const MONTHLY_WORDS = /\bmonth(?:ly|s)?\b|\/\s*mo\b/i;
const YEARLY_WORDS = /\b(?:year|yearly|annual|annually|annum)\b|\/\s*yr\b/i;

function keyTyped(subject: SuggestSubject, key: string, policy: FieldPolicy, value: SuggestValue, words: string): boolean {
  if (policy === "worded" && typeof value === "string") return wordedTyped(value, words);
  if (subject === "subscriptions" && key === "period") {
    if (value === "monthly") return MONTHLY_WORDS.test(words);
    if (value === "yearly") return YEARLY_WORDS.test(words);
  }
  return typed(value, words);
}

export function suggestedKeys(
  subject: SuggestSubject,
  values: Readonly<Record<string, SuggestValue>>,
  ownerWords: string,
): string[] {
  const keys: string[] = [];
  for (const [key, policy] of Object.entries(SUGGEST_FIELDS[subject])) {
    if (policy !== "judgement" && policy !== "worded") continue;
    if (!Object.hasOwn(values, key)) continue;
    const value = values[key];
    if (filled(value) && !keyTyped(subject, key, policy, value, ownerWords)) keys.push(key);
  }
  return keys;
}

export function missingFacts(
  subject: SuggestSubject,
  values: Readonly<Record<string, SuggestValue>>,
  among?: readonly string[],
): string[] {
  const keys: string[] = [];
  for (const [key, policy] of Object.entries(SUGGEST_FIELDS[subject])) {
    if (policy !== "needed-fact") continue;
    if (among !== undefined && !among.includes(key)) continue;
    if (!Object.hasOwn(values, key) || !filled(values[key])) keys.push(key);
  }
  return keys;
}

export function suggestSubject(section: string): SuggestSubject | null {
  return Object.hasOwn(SUGGEST_FIELDS, section) ? (section as SuggestSubject) : null;
}

function suggestible(key: string): boolean {
  return Object.values(SUGGEST_FIELDS).some(
    (block) => Object.hasOwn(block, key) && (block[key] === "judgement" || block[key] === "worded"),
  );
}

export const isSuggestedKeys: Guard<string[]> = (value): value is string[] =>
  Array.isArray(value) &&
  new Set(value).size === value.length &&
  value.every((key) => typeof key === "string" && suggestible(key));
