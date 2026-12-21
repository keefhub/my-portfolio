// The rules of a task's links to notes and posts: types, texts and view helpers. Client-safe.

export type LinkKind = "note" | "post";
export type TaskLink = { id: string; taskId: string; kind: LinkKind; targetId: string; title: string; available: boolean };
export type LinkChoice = { kind: LinkKind; targetId: string; title: string };
export type LinkProblem = "duplicate" | "too-many";

export const LINK_LIMIT = 50;
export const LINK_KINDS: readonly LinkKind[] = ["note", "post"];

export function isLinkKind(value: unknown): value is LinkKind {
  return value === "note" || value === "post";
}

export function kindLabel(kind: LinkKind): "Note" | "Post" {
  return kind === "note" ? "Note" : "Post";
}

export const LINK_MESSAGES = {
  none: "No links yet.",
  gone: "No longer available",
  tooMany: "A task can hold at most 50 links.",
  saveFailed: "The link could not be saved. Try again.",
  removeFailed: "The link could not be removed. Try again.",
  noChoices: "You have no notes or posts to link yet.",
  noMatch: "No notes or posts match.",
  choicesFailed: "The notes and posts could not be loaded.",
  loadFailed: "Links could not be loaded.",
  loading: "Loading notes and posts",
} as const;

export function duplicateMessage(title: string): string {
  return `This task is already linked to ${title}.`;
}

export function removeQuestion(title: string): string {
  return `Remove the link "${title}"? Only the link is removed.`;
}

export function linkCountText(count: number): string {
  return count === 1 ? "1 link" : `${count} links`;
}

export function choiceLabel(choice: LinkChoice): string {
  return `${choice.title} (${kindLabel(choice.kind)})`;
}

export function choiceKey(choice: LinkChoice): string {
  return `${choice.kind}:${choice.targetId}`;
}

export function sortChoices(choices: readonly LinkChoice[]): LinkChoice[] {
  return [...choices].sort((a, b) => {
    const left = a.title.toLowerCase();
    const right = b.title.toLowerCase();
    if (left !== right) return left < right ? -1 : 1;
    if (a.kind !== b.kind) return a.kind === "note" ? -1 : 1;
    if (a.targetId !== b.targetId) return a.targetId < b.targetId ? -1 : 1;
    return 0;
  });
}

export function filterChoices(choices: readonly LinkChoice[], text: string): LinkChoice[] {
  const needle = text.trim().toLowerCase();
  if (needle === "") return [...choices];
  return choices.filter((choice) => choice.title.toLowerCase().includes(needle));
}

export function linksOfTask(links: readonly TaskLink[], taskId: string): TaskLink[] {
  return links.filter((link) => link.taskId === taskId);
}

export function linkCountOf(links: readonly TaskLink[], taskId: string): number {
  return linksOfTask(links, taskId).length;
}

export function readStoredLink(
  value: unknown,
): { id: string; taskId: string; kind: LinkKind; targetId: string; title: string } | null {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return null;
  const { id, taskId, kind, targetId, title } = value as Record<string, unknown>;
  if (typeof id !== "string" || typeof taskId !== "string" || typeof targetId !== "string" || typeof title !== "string") {
    return null;
  }
  if (!isLinkKind(kind)) return null;
  return { id, taskId, kind, targetId, title };
}
