import { findTarget } from "./assistantReader";
import { missingQuestion } from "./assistantQuestion";
import { joinWith, typedInLenient } from "./assistantText";
import { resolveNamedItem } from "./assistantSectionKit";
import type { NamedMatch, ResolveResult } from "./assistantSectionKit";
import type { DraftTag } from "./assistantSubscriptionStore";
import { tagKey } from "./taskTags";
import type { MoneyData } from "./assistantMoneyData";

// The tag job of the subscriptions section of the assistant: dropping a blank tag, reading the tags only when a tag was
// named, matching the typed words against them and asking the one question when they match several. Client-safe: it reads
// only through the loader it is handed.

type Stored = { name: string } | null;

export const NOT_SET_WORDS = ["not set", "none"];
export const DENIAL = /\b(?:not|no|none|without|unset|clear|cleared|remove|removed)\b|n't/i;

export function unknownTagMessage(words: string): string {
  return `There is no tag named "${words}". Pick an existing tag or add it first.`;
}

function question(values: Record<string, unknown>, stored: Stored, tags: readonly { name: string }[]): string {
  const typedName = typeof values.name === "string" ? values.name.trim() : "";
  const name = stored === null ? typedName : stored.name;
  return missingQuestion("subscription", name, [`tag (${joinWith(tags.map((tag) => tag.name), "or")})`]);
}

// Turns the typed tag of a reply's values into the draft tag it names (or none), or answers the one question.
export function resolveSubscriptionTag(
  values: Record<string, unknown>,
  ctx: { stored: Stored; loaders: { readMoneyData?(): Promise<MoneyData> }; instruction: string },
): Promise<ResolveResult> {
  type Tag = { id: string; name: string };
  const pick = (tag: Tag): NamedMatch<Tag> => ({ kind: "pick", value: { tagId: tag.id, label: tag.name } satisfies DraftTag });
  return resolveNamedItem<Tag>({
    values,
    key: "tag",
    load: async () => (ctx.loaders.readMoneyData === undefined ? [] : (await ctx.loaders.readMoneyData()).tags),
    match: (words, tags) => {
      const notSet = NOT_SET_WORDS.includes(words.toLowerCase());
      // Words the owner did not type name no tag; a not-set word is read against the owner's denial below.
      if (!notSet && !typedInLenient(ctx.instruction)(words)) return { kind: "ask" };
      const exact = tags.find((tag) => tagKey(tag.name) === tagKey(words));
      if (exact !== undefined) return pick(exact);
      if (notSet && DENIAL.test(ctx.instruction)) return { kind: "pick", value: null };
      if (notSet) return { kind: "none" };
      const found = findTarget(tags, words, { label: (tag) => tag.name, names: (tag) => [tag.name], containsOnly: false, blankFindsNothing: true });
      if (found.kind === "one") return pick(found.item);
      return found.kind === "many" ? { kind: "many", items: found.items } : { kind: "none" };
    },
    question: (tags) => question(values, ctx.stored, tags),
    unmatched: (words) => ({ tagId: null, label: words }) satisfies DraftTag,
  });
}
