// The rules for a task tag, shared by the server and the browser. Client-safe: no server code.

export type TagColour = 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8;

export const TAG_COLOURS: readonly TagColour[] = [1, 2, 3, 4, 5, 6, 7, 8];

export function isTagColour(value: unknown): value is TagColour {
  return typeof value === "number" && Number.isInteger(value) && value >= 1 && value <= 8;
}

export type TaskTag = { id: string; name: string; colour: TagColour };

export type TaskTagLink = { taskId: string; tagId: string };

export const TAG_NAME_LIMIT = 30;

export const TAG_NAME_PROBLEMS = ["name-required", "name-too-long", "name-bad-character"] as const;
export type TagNameProblem = (typeof TAG_NAME_PROBLEMS)[number] | "duplicate";

// What two names are compared by: the same name in other capitals is the same name.
export function tagKey(name: string): string {
  return name.trim().toLowerCase();
}

export function checkTagName(
  input: string,
  tags: readonly { id: string; name: string }[],
  selfId?: string,
  limit: number = TAG_NAME_LIMIT,
): { ok: true; name: string } | { ok: false; problem: TagNameProblem } {
  const name = input.trim();
  if (name === "") return { ok: false, problem: "name-required" };
  if (Array.from(name).length > limit) return { ok: false, problem: "name-too-long" };
  if (name.includes("\u0000")) return { ok: false, problem: "name-bad-character" };
  const key = tagKey(name);
  if (tags.some((tag) => tag.id !== selfId && tagKey(tag.name) === key)) {
    return { ok: false, problem: "duplicate" };
  }
  return { ok: true, name };
}

export function tagProblemMessage(problem: TagNameProblem): string {
  switch (problem) {
    case "name-required":
      return "A tag needs a name";
    case "name-too-long":
      return `A tag name can be at most ${TAG_NAME_LIMIT} characters`;
    case "name-bad-character":
      return "Remove the character that cannot be saved.";
    case "duplicate":
      return "A tag with that name already exists";
  }
}

export const TAG_MESSAGES: {
  saveFailed: string;
  deleteFailed: string;
  created: string;
  saved: string;
  deleted: string;
  tasksSaved: string;
  noTags: string;
} = {
  saveFailed: "The tag could not be saved. Try again.",
  deleteFailed: "The tag could not be deleted. Try again.",
  created: "Tag created",
  saved: "Tag saved",
  deleted: "Tag deleted",
  tasksSaved: "Tags saved",
  noTags: "No tags yet.",
};

export function tagDeleteQuestion(name: string, taskCount: number): string {
  const tasks = taskCount === 1 ? "1 task" : `${taskCount} tasks`;
  return `Delete the tag "${name}"? It is on ${tasks}. Every task stays; only the tag is removed.`;
}

// The task's tags, in the order of the tags.
export function tagsOfTask(tags: readonly TaskTag[], links: readonly TaskTagLink[], taskId: string): TaskTag[] {
  const ids = new Set(links.filter((link) => link.taskId === taskId).map((link) => link.tagId));
  return tags.filter((tag) => ids.has(tag.id));
}

export function taskCountOfTag(links: readonly TaskTagLink[], tagId: string): number {
  return links.filter((link) => link.tagId === tagId).length;
}
