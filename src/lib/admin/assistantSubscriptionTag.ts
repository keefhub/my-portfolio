import { findTarget } from "./assistantReader";
import { missingQuestion } from "./assistantQuestion";
import { joinWith } from "./assistantText";
import type { ResolveResult } from "./assistantSectionKit";
import type { DraftTag } from "./assistantSubscriptionStore";
import { tagKey } from "./taskTags";
import type { MoneyData } from "./assistantMoneyData";

// The tag job of the subscriptions section of the assistant: dropping a blank tag, reading the tags only when a tag was
// named, matching the typed words against them and asking the one question when they match several. Client-safe: it reads
// only through the loader it is handed.

type Stored = { name: string } | null;

export const NOT_SET_WORDS = ["not set", "none"];
export const DENIAL = /\b(?:not|no|none|without|unset|clear|cleared|remove|removed)\b|n't/i;

// The model's tag once the instruction was seen to deny one: the words travel with the mark so an exact tag name still wins.
export type ClearedTag = { clear: true; words: string };

export function isClearedTag(value: unknown): value is ClearedTag {
  return typeof value === "object" && value !== null && (value as { clear?: unknown }).clear === true && typeof (value as { words?: unknown }).words === "string";
}

export function unknownTagMessage(words: string): string {
  return `There is no tag named "${words}". Pick an existing tag or add it first.`;
}

// Whether the tag of a reply's values was typed. Not set and none count only with a denial word, and then become a cleared
// tag in the values; any other words must be in the instruction (named).
export function tagTyped(values: Record<string, unknown>, instruction: string, named: (words: string) => boolean): boolean {
  const value = values.tag;
  if (typeof value !== "string") return true;
  const words = value.trim();
  if (words === "") return true;
  if (NOT_SET_WORDS.includes(words.toLowerCase())) {
    if (DENIAL.test(instruction)) values.tag = { clear: true, words } satisfies ClearedTag;
    return true;
  }
  return named(words);
}

function question(values: Record<string, unknown>, stored: Stored, tags: readonly { name: string }[]): ResolveResult {
  const typedName = typeof values.name === "string" ? values.name.trim() : "";
  const name = stored === null ? typedName : stored.name;
  const text = missingQuestion("subscription", name, [`tag (${joinWith(tags.map((tag) => tag.name), "or")})`]);
  return { kind: "message", message: { kind: "message", reason: "ask", text } };
}

// Turns the typed tag of a reply's values into the draft tag it names (or none), or answers the one question.
export async function resolveSubscriptionTag(
  values: Record<string, unknown>,
  ctx: { stored: Stored; loaders: { readMoneyData?(): Promise<MoneyData> } },
): Promise<ResolveResult> {
  const { tag: given, ...rest } = values;
  const cleared = isClearedTag(given);
  const words = cleared ? given.words : typeof given === "string" ? given.trim() : "";
  if (words === "") return { kind: "values", values: rest };
  const tags = ctx.loaders.readMoneyData === undefined ? [] : (await ctx.loaders.readMoneyData()).tags;
  const pick = (tag: { id: string; name: string }): ResolveResult => ({ kind: "values", values: { ...rest, tag: { tagId: tag.id, label: tag.name } satisfies DraftTag } });
  const exact = tags.find((tag) => tagKey(tag.name) === tagKey(words));
  if (exact !== undefined) return pick(exact);
  if (cleared) return { kind: "values", values: { ...rest, tag: null } };
  const unmatched: ResolveResult = { kind: "values", values: { ...rest, tag: { tagId: null, label: words } satisfies DraftTag } };
  if (NOT_SET_WORDS.includes(words.toLowerCase())) return unmatched;
  const found = findTarget(tags, words, { label: (tag) => tag.name, names: (tag) => [tag.name], containsOnly: false, blankFindsNothing: true });
  if (found.kind === "one") return pick(found.item);
  if (found.kind === "many") return question(values, ctx.stored, found.items);
  return unmatched;
}
