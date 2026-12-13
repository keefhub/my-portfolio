import { checkTagName, tagKey, type TagNameProblem } from "@/lib/admin/taskTags";

// The owner's subscription tags: types, the one name rule (shared with the task tags) and the texts.

export type SubscriptionTag = { id: string; name: string };
export type SubscriptionTagLink = { subscriptionId: string; tagId: string };
export type TagOutcome = { ok: true } | { ok: false; message: string; gone: boolean };

export const SUBSCRIPTION_TAG_NAME_PROBLEMS: readonly TagNameProblem[] = [
  "name-required",
  "name-too-long",
  "name-bad-character",
  "duplicate",
];

export function checkSubscriptionTagName(
  input: string,
  tags: readonly SubscriptionTag[],
  selfId?: string,
): ReturnType<typeof checkTagName> {
  return checkTagName(input, tags, selfId);
}

export function sortTags<T extends { name: string }>(tags: readonly T[]): T[] {
  return tags
    .map((tag, index) => ({ tag, index, key: tagKey(tag.name) }))
    .sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : a.index - b.index))
    .map((entry) => entry.tag);
}

export function subscriptionTagProblemMessage(problem: TagNameProblem): string {
  switch (problem) {
    case "name-required":
      return "Give the tag a name.";
    case "name-too-long":
      return "A tag name can be at most 30 characters.";
    case "name-bad-character":
      return "Remove the character that cannot be saved.";
    case "duplicate":
      return "A tag with that name already exists.";
  }
}

export const SUBSCRIPTION_TAG_MESSAGES = {
  saveFailed: "The tag could not be saved. Try again.",
  deleteFailed: "The tag could not be deleted. Try again.",
  loadFailed: "The tags could not be loaded.",
  loading: "Loading tags…",
  noTags: "No tags yet",
  added: "Tag added",
  saved: "Tag saved",
  deleted: "Tag deleted",
  choiceFailed: "The tag could not be changed. Try again.",
  noTagsToChoose: "No tags yet. Make one in the Tags area.",
  untagged: "Untagged",
} as const;

export function tagOfSubscription(
  subscriptionId: string,
  tags: readonly SubscriptionTag[],
  links: readonly SubscriptionTagLink[],
): SubscriptionTag | null {
  const link = links.find((candidate) => candidate.subscriptionId === subscriptionId);
  if (!link) return null;
  return tags.find((tag) => tag.id === link.tagId) ?? null;
}

export function tagLineText(tag: SubscriptionTag | null): string {
  return tag === null ? SUBSCRIPTION_TAG_MESSAGES.untagged : `Tag: ${tag.name}`;
}

export function subscriptionTagGoneMessage(name: string): string {
  return `The tag "${name}" no longer exists.`;
}

export function subscriptionTagDeleteQuestion(name: string): string {
  return `Delete the tag "${name}"? Every subscription stays. This cannot be undone.`;
}
