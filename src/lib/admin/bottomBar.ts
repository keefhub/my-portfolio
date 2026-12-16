import { ADMIN_SECTIONS, type SectionId } from "./sections";

// The phone bottom bar's rules: limits, default, checks and sentences. Client-safe; run by the picker, hook, store and server.

export const BAR_MIN = 1;
export const BAR_MAX = 4;

export type BarProblem = "bar-empty" | "bar-too-many" | "invalid";

export const DEFAULT_BAR: readonly SectionId[] = ADMIN_SECTIONS.filter((s) => s.onBar).map((s) => s.id);

const TOO_MANY = "The bar holds at most 4 sections";
const EMPTY = "Choose at least 1 section for the bar";

export const BAR_PROBLEM_MESSAGES: Record<BarProblem, string> = {
  "bar-empty": EMPTY,
  "bar-too-many": TOO_MANY,
  invalid: "That bar choice is not valid.",
};

export const BAR_MESSAGES = {
  saved: "Bottom bar saved",
  limitReached: TOO_MANY,
  empty: EMPTY,
  notSaved: "The bottom bar was not saved. It stays as it was.",
};

function isKnown(id: string): id is SectionId {
  return ADMIN_SECTIONS.some((s) => s.id === id);
}

export function checkBarChoice(value: unknown): { ok: true; sections: SectionId[] } | { ok: false; problem: BarProblem } {
  if (!Array.isArray(value)) return { ok: false, problem: "invalid" };
  const seen = new Set<string>();
  for (const element of value) {
    if (typeof element !== "string" || !isKnown(element) || seen.has(element)) return { ok: false, problem: "invalid" };
    seen.add(element);
  }
  if (value.length < BAR_MIN) return { ok: false, problem: "bar-empty" };
  if (value.length > BAR_MAX) return { ok: false, problem: "bar-too-many" };
  return { ok: true, sections: [...(value as SectionId[])] };
}

export function usableBar(value: unknown): SectionId[] | null {
  if (!Array.isArray(value)) return null;
  const kept: SectionId[] = [];
  for (const element of value) {
    if (typeof element === "string" && isKnown(element) && !kept.includes(element)) kept.push(element);
  }
  const cut = kept.slice(0, BAR_MAX);
  return cut.length === 0 ? null : cut;
}

export function shownBar(choice: readonly SectionId[] | null): readonly SectionId[] {
  return choice ?? DEFAULT_BAR;
}

export function canAdd(choice: readonly SectionId[]): boolean {
  return choice.length < BAR_MAX;
}

export function moveInBar(choice: readonly SectionId[], index: number, by: number): SectionId[] {
  const copy = [...choice];
  const target = index + by;
  if (index < 0 || index >= copy.length || target < 0 || target >= copy.length) return copy;
  [copy[index], copy[target]] = [copy[target], copy[index]];
  return copy;
}
