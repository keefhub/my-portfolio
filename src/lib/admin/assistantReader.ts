import { hasForeignEmoji, hasForeignPictographOrMark, leftOutTyped, normalise as normaliseText, targetTyped, typedExactly, typedIn, typedInLenient } from "./assistantText";

// The steps every model-reply reader shares: the emoji check, the typed-in checks, finding the stored record a reply names,
// the not-found and nothing-changed words and the safety net around a reader. Relative imports only, so plain Node can
// load the readers that use it.

export function message<R extends string>(reason: R, text: string): { kind: "message"; reason: R; text: string } {
  return { kind: "message", reason, text };
}

// Whether any string holds an emoji the instruction did not contain. With marks counted, the marks (c) (r) (tm) count as
// emoji unless typed (the task readers); otherwise they are always allowed (every other reader).
export function hasForeignEmojiIn(texts: readonly string[], instruction: string, marksCount = false): boolean {
  const check = marksCount ? hasForeignPictographOrMark : hasForeignEmoji;
  return texts.some((text) => check(text, instruction));
}

export type TypedChecks = {
  named: (value: string) => boolean;
  exact: (value: string) => boolean;
  target: (value: string) => boolean;
  leftOut: (items: readonly string[]) => boolean;
};

// The typed-in checks of one instruction. Strict: a name that reads as nothing counts only when blank; lenient: it counts as typed.
export function typedChecks(instruction: string, mode: "strict" | "lenient"): TypedChecks {
  const named = mode === "strict" ? typedIn(instruction) : typedInLenient(instruction);
  return {
    named,
    exact: typedExactly(instruction),
    target: (value) => targetTyped(value, named),
    leftOut: (items) => leftOutTyped(items, named),
  };
}

export type Matcher<T> = { equal: (item: T) => boolean; contains: (item: T) => boolean };

export type Found<T> = { kind: "none" } | { kind: "one"; item: T } | { kind: "many"; items: T[]; labels: string[] };

// The item a target names: the items whose name equals the target first, else those whose name contains it.
//   names: the names of an item; normalise: how a name and the target are compared; extra: a second way an item can match;
//   containsOnly: skip the equal pass; blankFindsNothing: a blank target finds nothing; sort: the order of many; label: how many shows.
export function findTarget<T>(
  items: readonly T[],
  target: string,
  options: {
    label: (item: T) => string;
    names: (item: T) => readonly string[];
    normalise?: (text: string) => string;
    extra?: Matcher<T>;
    containsOnly?: boolean;
    blankFindsNothing?: boolean;
    sort?: (a: T, b: T) => number;
  },
): Found<T> {
  const normalise = options.normalise ?? normaliseText;
  const wanted = normalise(target);
  if (wanted === "" && options.blankFindsNothing === true) return { kind: "none" };
  const names = (item: T): string[] => options.names(item).map(normalise);
  const equal = options.containsOnly === true ? [] : items.filter((item) => names(item).includes(wanted) || options.extra?.equal(item) === true);
  const matches = equal.length > 0 ? equal : items.filter((item) => names(item).some((name) => name.includes(wanted)) || options.extra?.contains(item) === true);
  if (matches.length === 0) return { kind: "none" };
  if (matches.length === 1) return { kind: "one", item: matches[0] };
  const ordered = options.sort === undefined ? matches : [...matches].sort(options.sort);
  return { kind: "many", items: ordered, labels: ordered.map(options.label) };
}

export function notFoundText(noun: string, name: string): string {
  return `No ${noun} matching "${name}" was found. Nothing was changed.`;
}

export function nothingText(noun: string): string {
  return `That would not change the ${noun}. Nothing was changed.`;
}

export function firstProblem<K extends string, P>(order: readonly K[], problems: Partial<Record<K, P>>): P | null {
  for (const key of order) {
    const problem = problems[key];
    if (problem !== undefined) return problem;
  }
  return null;
}

// A reader's work, with a thrown parse error turned into its unclear reply. A failed record read made outside is not caught here.
export function readSafely<T, U>(read: () => T, unclear: U): T | U {
  try {
    return read();
  } catch {
    return unclear;
  }
}

export async function readSafelyAsync<T, U>(read: () => Promise<T>, unclear: U): Promise<T | U> {
  try {
    return await read();
  } catch {
    return unclear;
  }
}
