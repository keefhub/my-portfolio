import type { FromEntry, ModelReply } from "./assistantParse";
import { hasForeignEmoji, hasForeignPictographOrMark, leftOutTyped, normalise as normaliseText, typedIn } from "./assistantText";

// The steps every model-reply reader shares: the emoji check, a reader's own check of what was typed, finding the stored record a reply names,
// the not-found and nothing-changed words and the safety net around a reader. Relative imports only, so plain Node can
// load the readers that use it.

// What the owner said in this turn and what the reply quoted of it.
export type Heard = { instruction: string; today: string; from: readonly FromEntry[]; earlier: readonly FromEntry[] };

export function heardOf(
  context: { instruction: string; today?: string; earlierFrom?: readonly FromEntry[] },
  from: readonly FromEntry[] = [],
): Heard {
  return { instruction: context.instruction, today: context.today ?? "", from, earlier: context.earlierFrom ?? [] };
}

// The left-out details the owner typed; any other is dropped.
export function keptLeftOut(items: readonly string[], instruction: string): string[] {
  const named = typedIn(instruction);
  return items.filter((item) => leftOutTyped([item], named));
}

export function message<R extends string>(reason: R, text: string): { kind: "message"; reason: R; text: string } {
  return { kind: "message", reason, text };
}

// Whether any string holds an emoji the instruction did not contain. With marks counted, the marks (c) (r) (tm) count as
// emoji unless typed (the task readers); otherwise they are always allowed (every other reader).
function hasForeignEmojiIn(texts: readonly string[], instruction: string, marksCount: boolean): boolean {
  const check = marksCount ? hasForeignPictographOrMark : hasForeignEmoji;
  return texts.some((text) => check(text, instruction));
}

// The one safety gate every reader of a model reply goes through, in this order: parse the reply, check that no text of it
// holds an emoji the instruction did not contain, check that what it names was typed in the instruction, and only then build
// the answer. A reply that fails a step is the reader's unclear answer. A reader's order of other steps (finding the record
// a reply names) is its own and runs outside the gate; the task editor finds its task before it calls the gate.
//   texts: every string of the parsed reply; marks: the marks (c) (r) (tm) count as emoji (the task readers);
//   typed: omitted when the reader checks nothing else; safe: false lets an error of build reach the caller instead of
//   becoming the unclear answer (the task readers).
export type ReaderGuard<C extends { instruction: string }, P, R> = {
  parse(reply: ModelReply, ctx: C): P | null;
  texts(parsed: P): readonly string[];
  marks?: boolean;
  typed?(parsed: P, ctx: C): boolean;
  unclear: R;
  safe?: boolean;
};

function admitted<C extends { instruction: string }, P, R>(guard: ReaderGuard<C, P, R>, reply: ModelReply, ctx: C): P | null {
  const parsed = guard.parse(reply, ctx);
  if (parsed === null) return null;
  if (hasForeignEmojiIn(guard.texts(parsed), ctx.instruction, guard.marks === true)) return null;
  if (guard.typed !== undefined && !guard.typed(parsed, ctx)) return null;
  return parsed;
}

export function readGuarded<C extends { instruction: string }, P, R>(
  guard: ReaderGuard<C, P, R> & { build(parsed: P, ctx: C): R },
  reply: ModelReply,
  ctx: C,
): R {
  const run = (): R => {
    const parsed = admitted(guard, reply, ctx);
    return parsed === null ? guard.unclear : guard.build(parsed, ctx);
  };
  if (guard.safe === false) return run();
  try {
    return run();
  } catch {
    return guard.unclear;
  }
}

// The same gate for a build that reads a record while it builds (a failed read is then the unclear answer, as any error is).
export async function readGuardedAsync<C extends { instruction: string }, P, R>(
  guard: ReaderGuard<C, P, R> & { build(parsed: P, ctx: C): Promise<R> },
  reply: ModelReply,
  ctx: C,
): Promise<R> {
  const run = async (): Promise<R> => {
    const parsed = admitted(guard, reply, ctx);
    return parsed === null ? guard.unclear : guard.build(parsed, ctx);
  };
  if (guard.safe === false) return run();
  try {
    return await run();
  } catch {
    return guard.unclear;
  }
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
