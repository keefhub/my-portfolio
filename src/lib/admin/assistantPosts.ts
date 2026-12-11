import type { BlogPostContent as BlogPostContentType } from "@/lib/admin/blogposts";
import type * as ListModule from "@/lib/admin/list";
import type * as Wire from "@/lib/admin/wire";
import { blogPostFromData, checkBlogPost, parseTags, sortBlogPosts } from './blogposts';
import { deleteQuestion } from './list';
import { isObject } from './wire';

// Type-only aliases keep the module list readable; the runtime imports above are relative so plain Node resolves them.
type BlogPostContent = BlogPostContentType;
type DeleteQuestionFn = typeof ListModule.deleteQuestion;
type IsObjectFn = typeof Wire.isObject;
export type PostModuleFns = { deleteQuestion: DeleteQuestionFn; isObject: IsObjectFn };

// Turns the model's reply about one blog post into a checked proposal or a plain message.
// Client-safe: it reads nothing and writes nothing.

export type PostProblems = { title?: string; excerpt?: string; date?: string; slug?: string; body?: string };
export type PostRecord = { slug: string; published: boolean; data: unknown };
export type PostEntry = { id: string; position: number; content: BlogPostContent };

export type PostAddProposal = { content: BlogPostContent; problems: PostProblems; note: string | null };
export type PostEditProposal = {
  entryId: string;
  before: BlogPostContent;
  after: BlogPostContent;
  problems: PostProblems;
  note: string | null;
};
export type PostDeletion = { entryId: string; before: BlogPostContent };

export type PostMessage = {
  kind: "message";
  reason: "unclear" | "cannot" | "not-found" | "ambiguous" | "nothing";
  text: string;
};
export type PostReply =
  | { kind: "post-add"; proposal: PostAddProposal }
  | { kind: "post-edit"; edit: PostEditProposal }
  | { kind: "post-delete"; deletion: PostDeletion }
  | PostMessage;

function leftOutText(details: readonly string[]): string {
  const marked = details.map((detail) => `"${detail}"`);
  const list = marked.length === 1 ? marked[0] : `${marked.slice(0, -1).join(", ")} and ${marked[marked.length - 1]}`;
  return `The assistant drafts a post's title, address, excerpt, tags, date and text and changes only a post's title, excerpt, tags and date, so ${list} ${marked.length === 1 ? "is" : "are"} left out.`;
}

export const POST_ASSISTANT_MESSAGES = {
  unclear: "The assistant could not prepare a post change from that. Nothing was changed. Try rewording it.",
  publish: "The assistant cannot publish or unpublish a post. Publish with the Publish button. Nothing was changed.",
  nothing: "That would not change the post. Nothing was changed.",
  added: "Post saved as a draft.",
  saved: "Post saved.",
  deleted: "Post deleted.",
  rejected: "Nothing was saved.",
  cancelled: "Nothing was saved. The post was not deleted.",
  changed: "The post changed since the proposal was made. Nothing was saved. Ask again for a fresh proposal.",
  gone: "The post no longer exists. Nothing was saved.",
  changedDelete: "The post changed since the proposal was made. Nothing was deleted. Ask again for a fresh proposal.",
  goneDelete: "The post no longer exists. Nothing was deleted.",
  notSaved: "The post was not saved. Try again.",
  notDeleted: "The post was not deleted. Try again.",
  notFound(name: string): string {
    return `No post matching "${name}" was found. Nothing was changed.`;
  },
  which(labels: readonly string[]): string {
    let list: string;
    if (labels.length > 5) list = `${labels.slice(0, 5).join(", ")} and ${labels.length - 5} more`;
    else if (labels.length <= 1) list = labels.join("");
    else list = `${labels.slice(0, -1).join(", ")} or ${labels[labels.length - 1]}`;
    return `Which post do you mean: ${list}? Nothing was changed.`;
  },
  leftOut: leftOutText,
  taken(address: string): string {
    return `A post with the address "${address}" is already taken. Nothing was saved.`;
  },
  confirm(title: string): string {
    return deleteQuestion(title);
  },
};

const KINDS = ["post-add", "post-edit", "post-delete", "post-publish"] as const;
type Kind = (typeof KINDS)[number];

export function postKind(text: string): Kind | null {
  const trimmed = text.trim();
  try {
    const parsed: unknown = JSON.parse(trimmed);
    if (!isObject(parsed)) return null;
    return KINDS.find((kind) => kind === parsed.kind) ?? null;
  } catch {
    return KINDS.find((kind) => trimmed.startsWith(`{"kind":"${kind}"`)) ?? null;
  }
}

export function slugOf(text: string): string {
  return text
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

export function sameContent(a: BlogPostContent, b: BlogPostContent): boolean {
  return (
    a.title.trim() === b.title.trim() &&
    a.excerpt.trim() === b.excerpt.trim() &&
    a.date.trim() === b.date.trim() &&
    a.coverImage.trim() === b.coverImage.trim() &&
    a.coverAlt.trim() === b.coverAlt.trim() &&
    parseTags(a.tags).join(", ") === parseTags(b.tags).join(", ") &&
    a.slug === b.slug &&
    a.body === b.body &&
    a.featured === b.featured &&
    a.status === b.status
  );
}

const UNCLEAR: PostMessage = { kind: "message", reason: "unclear", text: POST_ASSISTANT_MESSAGES.unclear };
const PICTOGRAPH = /\p{Extended_Pictographic}/u;
const DAY_SHAPE = /^\d{4}-\d{2}-\d{2}$/;

function normalise(text: string): string {
  return text.replace(/[©®™]/g, "").replace(/\s+/g, " ").trim().toLowerCase();
}

function hasForeignEmoji(text: string, instruction: string): boolean {
  for (const char of text) {
    if (char === "©" || char === "®" || char === "™" || !PICTOGRAPH.test(char)) continue;
    if (!instruction.includes(char)) return true;
  }
  return false;
}

function proseTyped(text: string, instruction: string): boolean {
  const words = [...(text.match(/\d+/g) ?? []), ...(text.match(/https?:\/\/\S+/g) ?? [])];
  return words.every((word) => instruction.includes(word));
}

type Parsed = {
  kind: "post-add" | "post-edit" | "post-delete";
  target: string;
  title: string;
  address: string;
  excerpt: string;
  tags: string[];
  date: string;
  body: string;
  set: { title?: string; excerpt?: string; tags?: string[]; date?: string };
  leftOut: string[];
};

function stringList(value: unknown): string[] | null {
  if (value === undefined) return [];
  if (!Array.isArray(value) || !value.every((item) => typeof item === "string")) return null;
  return value as string[];
}

function optionalText(value: unknown): string | null {
  if (value === undefined || value === null) return "";
  return typeof value === "string" ? value : null;
}

function parse(text: string): Parsed | null {
  let raw: unknown;
  try {
    raw = JSON.parse(text.trim());
  } catch {
    return null;
  }
  if (!isObject(raw)) return null;
  const kind = raw.kind;
  if (kind !== "post-add" && kind !== "post-edit" && kind !== "post-delete") return null;
  const out: Parsed = { kind, target: "", title: "", address: "", excerpt: "", tags: [], date: "", body: "", set: {}, leftOut: [] };
  const leftOut = stringList(raw.leftOut);
  if (leftOut === null || leftOut.length > 5) return null;
  out.leftOut = leftOut;
  if (kind === "post-add") {
    if (typeof raw.title !== "string") return null;
    const address = optionalText(raw.address);
    const excerpt = optionalText(raw.excerpt);
    const date = optionalText(raw.date);
    const body = optionalText(raw.body);
    const tags = stringList(raw.tags);
    if (address === null || excerpt === null || date === null || body === null || tags === null) return null;
    Object.assign(out, { title: raw.title, address, excerpt, date, body, tags });
    return out;
  }
  if (typeof raw.target !== "string") return null;
  out.target = raw.target;
  if (kind === "post-delete") return out;
  const set = raw.set === undefined ? {} : raw.set;
  if (!isObject(set)) return null;
  for (const key of ["title", "excerpt", "date"] as const) {
    const value = set[key];
    if (value === undefined) continue;
    if (typeof value !== "string") return null;
    out.set[key] = value;
  }
  if (set.tags !== undefined) {
    const tags = stringList(set.tags);
    if (tags === null) return null;
    out.set.tags = tags;
  }
  return out;
}

function typedIn(parsed: Parsed, instruction: string): boolean {
  const said = normalise(instruction);
  const named = (value: string): boolean => {
    const wanted = normalise(value);
    return wanted === "" ? value.trim() === "" : said.includes(wanted);
  };
  const exact = (value: string): boolean => value.trim() === "" || instruction.includes(value.trim());
  const day = (value: string): boolean => value.trim() === "" || (DAY_SHAPE.test(value.trim()) && exact(value));
  if (parsed.kind !== "post-add") {
    const target = parsed.target;
    if (target.length < 1 || target.length > 200 || target.trim() === "" || !named(target)) return false;
  }
  if (!named(parsed.title) || !parsed.tags.every(named) || !day(parsed.date)) return false;
  if (parsed.address.trim() !== "") {
    const slug = slugOf(parsed.address);
    if (slug === "" || !slugOf(instruction).includes(slug)) return false;
  }
  const set = parsed.set;
  if (set.title !== undefined && !named(set.title)) return false;
  if (set.tags !== undefined && !set.tags.every(named)) return false;
  if (set.date !== undefined && !day(set.date)) return false;
  for (const prose of [parsed.excerpt, parsed.body, set.excerpt ?? ""]) {
    if (!proseTyped(prose, instruction)) return false;
  }
  return parsed.leftOut.every((item) => item.length >= 1 && item.length <= 200 && item.trim() !== "" && named(item));
}

function hasEmoji(parsed: Parsed, instruction: string): boolean {
  const strings = [
    parsed.target,
    parsed.title,
    parsed.address,
    parsed.excerpt,
    parsed.date,
    parsed.body,
    ...parsed.tags,
    ...parsed.leftOut,
    ...Object.values(parsed.set).flat(),
  ];
  return strings.some((value) => hasForeignEmoji(value as string, instruction));
}

function problemsOf(content: BlogPostContent): PostProblems {
  const checked = checkBlogPost(content);
  if (checked.ok) return {};
  const problems: PostProblems = {};
  for (const field of ["title", "excerpt", "date", "slug", "body"] as const) {
    const message = checked.errors[field];
    if (message !== undefined) problems[field] = message;
  }
  return problems;
}

function entriesOf(records: readonly PostRecord[]): PostEntry[] {
  const entries = records.map((record) => ({
    id: record.slug,
    position: 0,
    content: blogPostFromData({ ...(isObject(record.data) ? record.data : {}), slug: record.slug, draft: !record.published }),
  }));
  return sortBlogPosts(entries);
}

function find(target: string, entries: readonly PostEntry[]): PostEntry[] {
  const wanted = normalise(target);
  const slug = slugOf(target);
  const equal = entries.filter(
    (entry) => normalise(entry.content.title) === wanted || (slug !== "" && entry.content.slug === slug),
  );
  if (equal.length > 0) return equal;
  return entries.filter(
    (entry) => normalise(entry.content.title).includes(wanted) || (slug !== "" && entry.content.slug.includes(slug)),
  );
}

export function readPostReply(
  text: string,
  records: readonly PostRecord[],
  context: { instruction: string; today: string },
): PostReply {
  try {
    if (postKind(text) === "post-publish") {
      return { kind: "message", reason: "cannot", text: POST_ASSISTANT_MESSAGES.publish };
    }
    const { instruction, today } = context;
    const parsed = parse(text);
    if (parsed === null || hasEmoji(parsed, instruction) || !typedIn(parsed, instruction)) return UNCLEAR;
    const note = parsed.leftOut.length > 0 ? leftOutText(parsed.leftOut) : null;

    if (parsed.kind === "post-add") {
      const title = parsed.title.trim();
      const address = parsed.address.trim();
      const content: BlogPostContent = {
        title,
        excerpt: parsed.excerpt.trim(),
        date: parsed.date.trim() === "" ? today : parsed.date.trim(),
        slug: address !== "" ? slugOf(address) : slugOf(title),
        tags: parseTags(parsed.tags.join(", ")).join(", "),
        coverImage: "",
        coverAlt: "",
        body: parsed.body.trim(),
        featured: false,
        status: "Draft",
      };
      return { kind: "post-add", proposal: { content, problems: problemsOf(content), note } };
    }

    const target = parsed.target.trim();
    const matches = find(target, entriesOf(records));
    if (matches.length === 0) {
      return { kind: "message", reason: "not-found", text: POST_ASSISTANT_MESSAGES.notFound(target) };
    }
    if (matches.length > 1) {
      const labels = matches.map((entry) => `"${entry.content.title}" (${entry.content.slug})`);
      return { kind: "message", reason: "ambiguous", text: POST_ASSISTANT_MESSAGES.which(labels) };
    }
    const entry = matches[0];
    if (parsed.kind === "post-delete") {
      return { kind: "post-delete", deletion: { entryId: entry.id, before: entry.content } };
    }
    const before = entry.content;
    const set = parsed.set;
    const after: BlogPostContent = {
      ...before,
      title: set.title !== undefined && set.title.trim() !== "" ? set.title.trim() : before.title,
      excerpt: set.excerpt !== undefined ? set.excerpt.trim() : before.excerpt,
      tags: set.tags !== undefined ? parseTags(set.tags.join(", ")).join(", ") : before.tags,
      date: set.date !== undefined && set.date.trim() !== "" ? set.date.trim() : before.date,
    };
    if (sameContent(before, after)) {
      return { kind: "message", reason: "nothing", text: POST_ASSISTANT_MESSAGES.nothing };
    }
    return { kind: "post-edit", edit: { entryId: entry.id, before, after, problems: problemsOf(after), note } };
  } catch {
    return UNCLEAR;
  }
}
