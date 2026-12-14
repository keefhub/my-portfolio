import type { BlogPostContent as BlogPostContentType } from "@/lib/admin/blogposts";
import type * as ListModule from "@/lib/admin/list";
import type * as Wire from "@/lib/admin/wire";
import type { BlogPostContent } from "./blogposts";
import { leftOut as leftOutText, which as whichText } from "./assistantText";
import { blogPostFromData, checkBlogPost, parseTags, sortBlogPosts } from "./blogposts";
import { deleteQuestion } from "./list";
import { parseModelText } from "./assistantParse";
import type { ModelReply } from "./assistantParse";
import { findTarget, message, notFoundText, nothingText, readGuarded, typedChecks } from "./assistantReader";
import type { ReaderContext, ReplyFamily } from "./assistantFamily";
import type { MessageReason } from "./assistant";
import { shiftDay } from "./calendar";
import { suggestedKeys } from "./assistantSuggest";
import { pickFrom } from "./assistantQuestion";
import type { PickState } from "./assistantQuestion";
import { isObject, isString, isStringList, nullable, optional, pick, where } from "./wire";

// Turns the model's reply about one blog post into a checked proposal or a plain message.
// Client-safe: it reads nothing and writes nothing.

export type PostProblems = { title?: string; excerpt?: string; date?: string; slug?: string; body?: string };
export type PostRecord = { slug: string; published: boolean; data: unknown };
export type PostEntry = { id: string; position: number; content: BlogPostContent };

export type PostAddProposal = { content: BlogPostContent; problems: PostProblems; note: string | null; suggested?: string[] };
export type PostEditProposal = {
  entryId: string;
  before: BlogPostContent;
  after: BlogPostContent;
  problems: PostProblems;
  note: string | null;
  suggested?: string[];
};
export type PostDeletion = { entryId: string; before: BlogPostContent };

export type PostMessage = {
  kind: "message";
  reason: Extract<MessageReason, "unclear" | "cannot" | "not-found" | "ambiguous" | "nothing">;
  text: string;
};
export type PostReply =
  | { kind: "post-add"; proposal: PostAddProposal }
  | { kind: "post-edit"; edit: PostEditProposal }
  | { kind: "post-delete"; deletion: PostDeletion }
  | PostMessage;

function postLeftOut(details: readonly string[]): string {
  return leftOutText(
    details,
    "The assistant drafts a post's title, address, excerpt, tags, date and text and changes only a post's title, excerpt, tags and date",
  );
}

export const POST_ASSISTANT_MESSAGES = {
  notPublished: "The assistant does not publish. This is a draft; publish it with the Publish button.",
  unclear: "The assistant could not prepare a post change from that. Nothing was changed. Try rewording it.",
  publish: "The assistant cannot publish or unpublish a post. Publish with the Publish button. Nothing was changed.",
  nothing: nothingText("post"),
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
    return notFoundText("post", name);
  },
  which(labels: readonly string[]): string {
    return whichText("post", labels, false);
  },
  leftOut: postLeftOut,
  taken(address: string): string {
    return `A post with the address "${address}" is already taken. Nothing was saved.`;
  },
  confirm(title: string): string {
    return deleteQuestion(title);
  },
};

export const postKinds: readonly string[] = ["post-add", "post-edit", "post-delete", "post-publish"];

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
// Sunday first, as Date.getUTCDay counts. The weekday words are resolved here, not through assistant.ts, whose
// aliased imports a plain module load cannot follow; the rule is that of resolveWeekday in assistant.ts.
const WEEKDAYS = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"] as const;
type Weekday = (typeof WEEKDAYS)[number];

function resolveWeekday(today: string, weekday: Weekday): string {
  const now = new Date(Date.UTC(Number(today.slice(0, 4)), Number(today.slice(5, 7)) - 1, Number(today.slice(8, 10)))).getUTCDay();
  const ahead = (WEEKDAYS.indexOf(weekday) - now + 7) % 7;
  return shiftDay(today, ahead === 0 ? 7 : ahead);
}

const DAY_SHAPE = /^\d{4}-\d{2}-\d{2}$/;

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

const leftOutOf = optional(where(isStringList, (list) => list.length <= 5));
const textOf = optional(nullable(isString));
const ADD = pick({ leftOut: leftOutOf, title: isString, address: textOf, excerpt: textOf, date: textOf, body: textOf, tags: optional(isStringList) });
const TARGETED = pick({ leftOut: leftOutOf, target: isString });
const EDIT = pick({
  leftOut: leftOutOf,
  target: isString,
  set: optional(pick({ title: optional(isString), excerpt: optional(isString), date: optional(isString), tags: optional(isStringList) })),
});

function parse(raw: unknown): Parsed | null {
  if (!isObject(raw)) return null;
  const kind = raw.kind;
  if (kind !== "post-add" && kind !== "post-edit" && kind !== "post-delete") return null;
  const out: Parsed = { kind, target: "", title: "", address: "", excerpt: "", tags: [], date: "", body: "", set: {}, leftOut: [] };
  if (kind === "post-add") {
    if (!ADD(raw)) return null;
    const { leftOut, title, address, excerpt, date, body, tags } = raw;
    return { ...out, leftOut: leftOut ?? [], title, address: address ?? "", excerpt: excerpt ?? "", date: date ?? "", body: body ?? "", tags: tags ?? [] };
  }
  if (kind === "post-delete") return TARGETED(raw) ? { ...out, leftOut: raw.leftOut ?? [], target: raw.target } : null;
  if (!EDIT(raw)) return null;
  const { title, excerpt, date, tags } = raw.set ?? {};
  const set: Parsed["set"] = {
    ...(title !== undefined && { title }),
    ...(excerpt !== undefined && { excerpt }),
    ...(date !== undefined && { date }),
    ...(tags !== undefined && { tags }),
  };
  return { ...out, leftOut: raw.leftOut ?? [], target: raw.target, set };
}

// The date word of a new post: blank, today, a weekday, or a day the owner typed exactly; null for anything else.
function postDate(raw: string, exact: (value: string) => boolean): { kind: "blank" | "today" | "typed"; text: string } | { kind: "weekday"; text: Weekday } | null {
  const text = raw.trim();
  if (text === "") return { kind: "blank", text };
  const word = text.toLowerCase().replace(/\s+/g, "");
  const weekday = WEEKDAYS.find((name) => name === word);
  if (weekday !== undefined) return { kind: "weekday", text: weekday };
  if (word === "today") return { kind: "today", text: word };
  if (DAY_SHAPE.test(text) && exact(text)) return { kind: "typed", text };
  return null;
}

function proposalTyped(parsed: Parsed, instruction: string): boolean {
  const { named, exact, target, leftOut } = typedChecks(instruction, "strict");
  const day = (value: string): boolean => value.trim() === "" || (DAY_SHAPE.test(value.trim()) && exact(value));
  if (parsed.kind !== "post-add" && !target(parsed.target)) return false;
  if (parsed.kind === "post-add") {
    if (!proseTyped(parsed.title, instruction) || postDate(parsed.date, exact) === null) return false;
  } else if (!named(parsed.title) || !parsed.tags.every(named) || !day(parsed.date)) return false;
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
  return leftOut(parsed.leftOut);
}

function textsOf(parsed: Parsed): string[] {
  const { target, title, address, excerpt, date, body, tags, leftOut, set } = parsed;
  const setTexts = [set.title, set.excerpt, set.date].filter(isString);
  return [target, title, address, excerpt, date, body, ...tags, ...leftOut, ...setTexts, ...(set.tags ?? [])];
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

// The reply text read here as the assistant store reads it, for a caller that holds only the text.
export function readPostReply(
  text: string,
  records: readonly PostRecord[],
  context: { instruction: string; today: string },
): PostReply {
  return readPostParsed(parseModelText(text, postKinds), records, context);
}

// The records are read only for a change or a delete of a saved post; a failed read is not an unclear reply.
export const postFamily: ReplyFamily<PostReply> = {
  kinds: postKinds,
  cutOffKinds: postKinds,
  async read(reply, ctx: ReaderContext) {
    const records = reply.kind === "post-edit" || reply.kind === "post-delete" ? await ctx.readPostsForAssistant() : [];
    return readPostParsed(reply, records, ctx);
  },
};

export function readPostParsed(
  reply: ModelReply,
  records: readonly PostRecord[],
  context: { instruction: string; today: string } & Partial<PickState>,
): PostReply {
  if (reply.kind === "post-publish") return message("cannot", POST_ASSISTANT_MESSAGES.publish);
  return readGuarded(
    {
      parse: (r) => parse(r.value),
      texts: textsOf,
      typed: (parsed, { instruction }) => proposalTyped(parsed, instruction),
      unclear: UNCLEAR,
      build: (parsed, ctx): PostReply => buildReply(parsed, records, ctx.today, ctx.instruction, Array.isArray(ctx.candidates) ? { pick: ctx.pick ?? null, candidates: ctx.candidates } : undefined),
    },
    reply,
    context,
  );
}

function buildReply(parsed: Parsed, records: readonly PostRecord[], today: string, instruction: string, state?: PickState): PostReply {
  const note = parsed.leftOut.length > 0 ? postLeftOut(parsed.leftOut) : null;

  if (parsed.kind === "post-add") {
    const title = parsed.title.trim();
    const address = parsed.address.trim();
    const when = postDate(parsed.date, typedChecks(instruction, "strict").exact);
    const date = when === null || when.kind === "blank" || when.kind === "today" ? today : when.kind === "weekday" ? resolveWeekday(today, when.text) : when.text;
    const dateWord = when === null || when.kind === "blank" ? today : when.text;
    const content: BlogPostContent = {
      title,
      excerpt: parsed.excerpt.trim(),
      date,
      slug: address !== "" ? slugOf(address) : slugOf(title),
      tags: parseTags(parsed.tags.join(", ")).join(", "),
      coverImage: "",
      coverAlt: "",
      body: parsed.body.trim(),
      featured: false,
      status: "Draft",
    };
    const suggested = suggestedKeys(
      "post",
      { title, slug: content.slug, excerpt: content.excerpt, tags: parsed.tags, date: dateWord, body: content.body },
      instruction,
    );
    const publishing = /(?<![\p{L}\p{N}])publish(?![\p{L}\p{N}])/iu.test(instruction) ? POST_ASSISTANT_MESSAGES.notPublished : null;
    const addNote = [note, publishing].filter((part): part is string => part !== null).join(" ") || null;
    return {
      kind: "post-add",
      proposal: { content, problems: problemsOf(content), note: addNote, ...(suggested.length > 0 && { suggested }) },
    };
  }

  const target = parsed.target.trim();
  const slug = slugOf(target);
  const found = pickFrom(findTarget(entriesOf(records), target, {
    names: (entry) => [entry.content.title],
    label: (entry) => `"${entry.content.title}" (${entry.content.slug})`,
    extra:
      slug === "" ? undefined : { equal: (entry) => entry.content.slug === slug, contains: (entry) => entry.content.slug.includes(slug) },
  }), state);
  if (found.kind === "none") return message("not-found", POST_ASSISTANT_MESSAGES.notFound(target));
  if (found.kind === "many") return message("ambiguous", POST_ASSISTANT_MESSAGES.which(found.labels));
  const entry = found.item;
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
  if (sameContent(before, after)) return message("nothing", POST_ASSISTANT_MESSAGES.nothing);
  const suggested = set.excerpt !== undefined ? suggestedKeys("post", { excerpt: set.excerpt }, instruction) : [];
  return {
    kind: "post-edit",
    edit: { entryId: entry.id, before, after, problems: problemsOf(after), note, ...(suggested.length > 0 && { suggested }) },
  };
}
