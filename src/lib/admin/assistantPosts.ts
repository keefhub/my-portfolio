import type { BlogPostContent as BlogPostContentType } from "@/lib/admin/blogposts";
import type * as ListModule from "@/lib/admin/list";
import type * as Wire from "@/lib/admin/wire";
import type { BlogPostContent } from "./blogposts";
import { leftOut as leftOutText, saidWhole, typedExactly, which as whichText } from "./assistantText";
import { blogPostFromData, checkBlogPost, parseTags, sortBlogPosts } from "./blogposts";
import { deleteQuestion } from "./list";
import { WEEKDAYS, dayOfWords } from "./assistantDay";
import { checkDraftedText, type DraftText } from "./assistantDraft";
import { parseModelText } from "./assistantParse";
import type { FromEntry, ModelReply } from "./assistantParse";
import { findTarget, message, notFoundText, nothingText, readGuarded, typedChecks } from "./assistantReader";
import type { ReaderContext, ReplyFamily } from "./assistantFamily";
import type { Heard } from "./assistantListFields";
import type { MessageReason } from "./assistant";
import { SUGGEST_FIELDS, suggestedKeys } from "./assistantSuggest";
import { factQuestion, missingQuestion, pickFrom } from "./assistantQuestion";
import type { PickState } from "./assistantQuestion";
import { marksOf, readFacts, type FactRecord, type FactsOf, type ReadFactsResult, type ReplyMarks, type WorkedMark } from "./assistantWorkedOut";
import { backsName, wordFit } from "./assistantWordFit";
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
  reason: Extract<MessageReason, "unclear" | "cannot" | "not-found" | "ambiguous" | "nothing" | "ask">;
  text: string;
};
export type PostReply =
  | { kind: "post-add"; proposal: PostAddProposal; marks?: ReplyMarks }
  | { kind: "post-edit"; edit: PostEditProposal; marks?: ReplyMarks }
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
const DAY_SHAPE = /^\d{4}-\d{2}-\d{2}$/;

type Parsed = {
  kind: "post-add" | "post-edit" | "post-delete";
  target: string;
  title: string;
  // Null when the reply names no address, like the date below.
  address: string | null;
  excerpt: string;
  tags: string[];
  // Null when the reply names no date: words it quoted beside it were then not understood.
  date: string | null;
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

// How each key of a post reply is read from the owner's words.
const ADDRESS_FACT = { fact: "name", row: "slug", compare: slugOf } as const;
const TAGS_FACT = { fact: "name", row: "tags" } as const;
const DATE_FACT = { fact: "day", row: "date" } as const;
const ADD_FACTS: FactsOf<typeof ADD> = {
  leftOut: "plain",
  title: "name",
  address: ADDRESS_FACT,
  excerpt: "drafted",
  date: DATE_FACT,
  body: "drafted",
  tags: TAGS_FACT,
};
const TARGETED_FACTS: FactsOf<typeof TARGETED> = { leftOut: "plain", target: "target" };
const EDIT_FACTS: FactsOf<typeof EDIT> = {
  leftOut: "plain",
  target: "target",
  set: { title: "name", excerpt: "drafted", date: DATE_FACT, tags: TAGS_FACT },
};

function parse(raw: unknown): Parsed | null {
  if (!isObject(raw)) return null;
  const kind = raw.kind;
  if (kind !== "post-add" && kind !== "post-edit" && kind !== "post-delete") return null;
  const out: Parsed = { kind, target: "", title: "", address: null, excerpt: "", tags: [], date: null, body: "", set: {}, leftOut: [] };
  if (kind === "post-add") {
    if (!ADD(raw)) return null;
    const { leftOut, title, address, excerpt, date, body, tags } = raw;
    return { ...out, leftOut: leftOut ?? [], title, address: address ?? null, excerpt: excerpt ?? "", date: date ?? null, body: body ?? "", tags: tags ?? [] };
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

function factsRead(facts: FactRecord, values: Record<string, unknown>, heard: Heard): ReadFactsResult {
  const { instruction: ownerWords, today, from, earlier } = heard;
  return readFacts({ facts, values, from, earlier, ownerWords, today, subject: "post" });
}

// A title is the assistant's to word, so the shared rule does not search the owner's words for it. One the reply quoted
// words for, spelled out from a typo or a short form, is still marked with them. Each of its words stands whole in the
// instruction or is backed by the quoted words: nothing else the owner wrote backs one loosely.
function titleMark(title: string, heard: Heard): WorkedMark | null {
  const entry = heard.from.find((item) => item.field === "title" && item.words.trim() !== "" && saidWhole(item.words, heard.instruction));
  if (entry === undefined) return null;
  const typed = wordsOf(heard.instruction);
  const rest = wordsOf(title).filter((word) => !typed.some((other) => wordFit(other, word) === "same"));
  return rest.length > 0 && backsName(rest.join(" "), entry.words) !== null ? { key: "title", words: entry.words } : null;
}

const wordsOf = (text: string): string[] => text.match(/[\p{L}\p{N}]+/gu) ?? [];

const DAY_WORDS = new RegExp(
  `^(?:(?:on|by|due)\\s+)*(?:today|tomorrow|yesterday|(?:(?:next|last)\\s+)?(?:${WEEKDAYS.join("|")})|in\\s+.+\\s+(?:days?|weeks?)|.+\\s+(?:days?|weeks?)\\s+ago)$`,
  "i",
);

// The marks of the drafted texts, or null when one carries a figure or link with no basis.
function draftMarks(texts: readonly DraftText[], backing: string, heard: Heard): WorkedMark[] | null {
  const check = checkDraftedText({ texts, from: heard.from, backing, ownerWords: heard.instruction });
  return check.unbacked.length > 0 ? null : check.worked;
}

const POST_ORDER = Object.keys(SUGGEST_FIELDS.post);

// The one question for the parts of a post not understood or absent, in the section's field order; null when there are none.
function askFacts(label: string, read: ReadFactsResult, absent: readonly string[]): PostMessage | null {
  const facts = POST_ORDER.filter((key) => absent.includes(key) || read.unread.some((part) => part.key === key));
  if (facts.length === 0) return null;
  const unread = read.unread.map(({ key, words }) => ({ key: askedAs(key), words }));
  return message("ask", factQuestion("post", label === "" ? null : label, unread, facts.map(askedAs)));
}

// The owner reads "address", as the card names that row.
const askedAs = (key: string): string => (key === "slug" ? "address" : key);

// A value carries the worked mark or "Suggested", never both: a key marked as a whole is not suggested. A mark of one
// tag or one figure leaves the rest of its value as it is.
const notWorked = (keys: readonly string[], worked: readonly WorkedMark[]): string[] =>
  keys.filter((key) => !worked.some((mark) => mark.key === key && mark.value === undefined));

// What the new post's date is, and whether the reply's own value gave it.
function addDate(parsed: Parsed, read: ReadFactsResult, impossible: boolean, today: string): string {
  const given = (parsed.date ?? "").trim();
  if (given === "") return today;
  if (impossible) return given;
  // A calendar date nobody gave becomes today's; a day word stands.
  if (read.suggested.includes("date") && !DAY_WORDS.test(given)) return today;
  return String(read.values.date);
}

function textsOf(parsed: Parsed): string[] {
  const { target, title, address, excerpt, date, body, tags, leftOut, set } = parsed;
  const setTexts = [set.title, set.excerpt, set.date].filter(isString);
  return [target, title, address ?? "", excerpt, date ?? "", body, ...tags, ...leftOut, ...setTexts, ...(set.tags ?? [])];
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
  facts: { "post-add": ADD_FACTS, "post-edit": EDIT_FACTS, "post-delete": TARGETED_FACTS, "post-publish": {} },
  async read(reply, ctx: ReaderContext) {
    const records = reply.kind === "post-edit" || reply.kind === "post-delete" ? await ctx.readPostsForAssistant() : [];
    return readPostParsed(reply, records, ctx);
  },
};

export function readPostParsed(
  reply: ModelReply,
  records: readonly PostRecord[],
  context: { instruction: string; today: string; earlierFrom?: readonly FromEntry[] } & Partial<PickState>,
): PostReply {
  if (reply.kind === "post-publish") return message("cannot", POST_ASSISTANT_MESSAGES.publish);
  return readGuarded(
    {
      parse: (r) => parse(r.value),
      texts: textsOf,
      // What nobody typed is asked about; only an unreadable target is unclear here.
      typed: ({ kind, target }) => kind === "post-add" || (target.trim() !== "" && target.length <= 200),
      unclear: UNCLEAR,
      build: (parsed, ctx): PostReply => {
        const heard: Heard = { instruction: ctx.instruction, today: ctx.today, from: reply.from ?? [], earlier: ctx.earlierFrom ?? [] };
        // A left-out detail the owner did not type is dropped.
        const typed = typedChecks(ctx.instruction, "strict");
        const given: Parsed = { ...parsed, leftOut: parsed.leftOut.filter((item) => typed.leftOut([item])) };
        const state = Array.isArray(ctx.candidates) ? { pick: ctx.pick ?? null, candidates: ctx.candidates } : undefined;
        return given.kind === "post-add" ? buildAdd(given, heard) : buildChange(given, records, heard, state);
      },
    },
    reply,
    context,
  );
}

function buildAdd(parsed: Parsed, heard: Heard): PostReply {
  const { instruction, today } = heard;
  const title = parsed.title.trim();
  const excerpt = parsed.excerpt.trim();
  const body = parsed.body.trim();
  const drafted = draftMarks(
    [{ key: "title", text: title }, { key: "excerpt", text: excerpt }, { key: "body", text: body }],
    "",
    heard,
  );
  if (drafted === null) return UNCLEAR;
  const day = (parsed.date ?? "").trim();
  // A typed date that is no real day stays, so the proposal shows the section's own problem with it.
  const impossible = DAY_SHAPE.test(day) && typedExactly(instruction)(day) && dayOfWords(day, today) === null;
  const read = factsRead(
    ADD_FACTS,
    { title, address: parsed.address?.trim() ?? null, excerpt, tags: parsed.tags, date: impossible ? undefined : parsed.date, body },
    heard,
  );
  const question = askFacts(title, read, read.absent);
  if (question !== null) return question;
  // An address the owner's words do not give is made from the title.
  const unbackedAddress = read.suggested.includes("slug");
  const address = unbackedAddress || !isString(read.values.address) ? "" : slugOf(read.values.address);
  const tags = Array.isArray(read.values.tags) ? read.values.tags.filter(isString) : [];
  const date = addDate(parsed, read, impossible, today);
  const content: BlogPostContent = {
    title,
    excerpt,
    date,
    slug: address !== "" ? address : slugOf(title),
    tags: parseTags(tags.join(", ")).join(", "),
    coverImage: "",
    coverAlt: "",
    body,
    featured: false,
    status: "Draft",
  };
  const mark = read.suggested.includes("title") ? titleMark(title, heard) : null;
  const worked = [...read.worked, ...(mark === null ? [] : [mark]), ...drafted];
  // Tags and a given date were judged by the reading above; a blank date is today's.
  const marked = [
    ...suggestedKeys("post", { title, slug: content.slug, excerpt, date: day === "" ? today : undefined, body }, instruction),
    ...read.suggested.filter((key) => key === "tags" || key === "date"),
    ...(unbackedAddress ? ["slug"] : []),
  ];
  const suggested = notWorked(POST_ORDER.filter((key) => marked.includes(key)), worked);
  const note = parsed.leftOut.length > 0 ? postLeftOut(parsed.leftOut) : null;
  const publishing = /(?<![\p{L}\p{N}])publish(?![\p{L}\p{N}])/iu.test(instruction) ? POST_ASSISTANT_MESSAGES.notPublished : null;
  const addNote = [note, publishing].filter((part): part is string => part !== null).join(" ") || null;
  return {
    kind: "post-add",
    proposal: { content, problems: problemsOf(content), note: addNote, ...(suggested.length > 0 && { suggested }) },
    ...marksOf(worked),
  };
}

function buildChange(parsed: Parsed, records: readonly PostRecord[], heard: Heard, state?: PickState): PostReply {
  // The target is the owner's own words or quoted ones.
  const named = factsRead({ target: "target" }, { target: parsed.target }, heard);
  if (named.absent.length > 0) return message("ask", missingQuestion("post", null, ["name"]));
  const target = String(named.values.target).trim();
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
  const drafted = draftMarks(
    parsed.set.excerpt === undefined ? [] : [{ key: "excerpt", text: parsed.set.excerpt }],
    `${before.title}\n${before.excerpt}`,
    heard,
  );
  if (drafted === null) return UNCLEAR;
  const read = factsRead({ set: EDIT_FACTS.set as FactRecord }, { set: parsed.set }, heard);
  const set = read.values.set as Parsed["set"];
  const newTitle = parsed.set.title?.trim() ?? "";
  const mark = read.absent.includes("title") ? titleMark(newTitle, heard) : null;
  const absent = read.absent.filter((key) => !(key === "title" && mark !== null));
  const question = askFacts(before.title, read, absent);
  if (question !== null) return question;
  const title = mark !== null ? newTitle : (set.title?.trim() ?? "");
  const after: BlogPostContent = {
    ...before,
    title: title !== "" ? title : before.title,
    excerpt: set.excerpt !== undefined ? set.excerpt.trim() : before.excerpt,
    tags: set.tags !== undefined ? parseTags(set.tags.join(", ")).join(", ") : before.tags,
    date: set.date !== undefined && set.date.trim() !== "" ? set.date.trim() : before.date,
  };
  if (sameContent(before, after)) return message("nothing", POST_ASSISTANT_MESSAGES.nothing);
  const worked = [...read.worked, ...(mark === null ? [] : [mark]), ...drafted];
  const marked = parsed.set.excerpt !== undefined ? suggestedKeys("post", { excerpt: parsed.set.excerpt }, heard.instruction) : [];
  const suggested = notWorked(marked, worked);
  const note = parsed.leftOut.length > 0 ? postLeftOut(parsed.leftOut) : null;
  return {
    kind: "post-edit",
    edit: { entryId: entry.id, before, after, problems: problemsOf(after), note, ...(suggested.length > 0 && { suggested }) },
    ...marksOf(worked),
  };
}
