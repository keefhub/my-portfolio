import { checkTagName, tagKey } from "@/lib/admin/taskTags";
import { subscriptionTagProblemMessage } from "@/lib/admin/subscriptionTags";
import { subscriptionsOfTag } from "@/lib/admin/assistantMoneyData";
import { TAGS_ENDPOINT, tagApprove, type TagContent } from "@/lib/admin/assistantMoneyApprove";
import { keepFields, keysWithin, orNone, text } from "@/lib/admin/assistantSectionKit";
import type { SectionDescriptor } from "@/lib/admin/assistantSectionKit";
import { hasOnlyKeys, isObject } from "@/lib/admin/wire";

// The subscription tags section of the assistant: a tag holds one name. Which subscriptions hold a tag is read for a delete
// only, to say what goes with it.

const KEYS = ["name"] as const;
const LISTED = 10;

function trim(c: TagContent): TagContent {
  return { name: c.name.trim() };
}

function dependentLines(names: readonly string[]): string[] {
  const kept = "The subscriptions are kept.";
  if (names.length === 0) return ["No subscription has this tag.", kept];
  const shown = names.slice(0, LISTED).join(", ");
  const more = names.length > LISTED ? ` and ${names.length - LISTED} more` : "";
  const noun = names.length === 1 ? "subscription" : "subscriptions";
  return [`The tag is removed from ${names.length} ${noun}: ${shown}${more}.`, kept];
}

export const subscriptionTagsSection: SectionDescriptor<TagContent> = {
  noun: "tag",
  article: "a",
  holds: "only a name",
  unclear: "The assistant could not prepare a tag change from that. Nothing was changed. Try rewording it.",
  endpoint: TAGS_ENDPOINT,
  // The name is the model's copy of the owner's words and is checked by the tag rules, so it has no typed-in check; a target still must be typed.
  fields: [{ key: "name", kind: "text", role: "plain", on: "both" }],
  rowKeys: KEYS,
  label: (c) => c.name,
  name: (c) => c.name,
  names: (c) => [c.name],
  rows: (c) => [{ key: "name", label: "Name", value: orNone(c.name), raw: c.name.trim() }],
  deletionRows: (c) => [{ label: "Name", value: orNone(c.name) }],
  toData: (c) => ({ name: c.name.trim() }),
  fromData: (data) => {
    if (!isObject(data) || typeof data.name !== "string") throw new Error("A tag is not readable.");
    return { name: data.name };
  },
  parse: (value) => (isObject(value) && hasOnlyKeys(value, [...KEYS]) && typeof value.name === "string" ? { name: value.name } : null),
  trim,
  // Uniqueness is the kit's uniqueName rule, so the list is empty here.
  check: (working) => {
    const result = checkTagName(working.name, []);
    return result.ok
      ? { content: { name: result.name }, errors: {} }
      : { content: trim(working), errors: { name: subscriptionTagProblemMessage(result.problem) } };
  },
  blank: (fields) => ({ name: text(fields.name) }),
  sameEntry: (a, b) => tagKey(b.name) !== "" && tagKey(a.name) === tagKey(b.name),
  edit: (c, set) => ({ working: { name: set.name !== undefined ? text(set.name) : c.name }, newFrom: 0, duplicates: [], missing: null }),
  prose: () => "",
  keepStored: (before, after, baseline) => keepFields(before, after, baseline, KEYS),
  extras: {
    modelKinds: { add: "sub-tag-add", edit: "sub-tag-edit", delete: "sub-tag-delete", flattenSet: true, cutOff: true },
    rules: {
      requiredAdd: ["name"],
      // An exact name is preferred and a blank target finds nothing.
      findOptions: () => ({ containsOnly: false, blankFindsNothing: true }),
      blankTargetFindsNothing: true,
      uniqueName: true,
      acceptsProblems: (problems) => keysWithin(problems, KEYS),
    },
    duplicate: () => "A tag with that name already exists.",
    approve: () => tagApprove(),
    dependents: async (entry, loaders) => {
      if (loaders.readMoneyData === undefined) throw new Error("The subscriptions could not be read.");
      const data = await loaders.readMoneyData();
      return dependentLines(subscriptionsOfTag(entry.id, data).map((subscription) => subscription.name));
    },
  },
};
