import { checkProfile, type ProfileContent, type SocialLink } from "@/lib/admin/profile";
import { leftOut as leftOutText, normalise } from "@/lib/admin/assistantText";
import { draftMarks, type DraftText } from "@/lib/admin/assistantDraft";
import { heardOf, keptLeftOut, message, nothingText, readGuarded, type Heard } from "@/lib/admin/assistantReader";
import type { FromEntry, ModelReply } from "@/lib/admin/assistantParse";
import type { ReaderContext, ReplyFamily } from "@/lib/admin/assistantFamily";
import { isObject, isString, isStringList, listOf, nullable, optional, partial, pick, shape, where, type Guard } from "@/lib/admin/wire";
import { SUGGEST_FIELDS, suggestedKeys, type SuggestValue } from "@/lib/admin/assistantSuggest";
import { factQuestion } from "@/lib/admin/assistantQuestion";
import { marksOf, readFacts, suggestedBeside, type FactsOf, type ReadFactsResult, type ReplyMarks, type WorkedMark } from "@/lib/admin/assistantWorkedOut";

// Turns the model's reply about the profile into a checked proposal or a plain message.
// Client-safe: it reads nothing, writes nothing and logs nothing.

export type ProfileEditProposal = { before: ProfileContent; after: ProfileContent; note: string | null; suggested?: string[] };

export type ProfileMessage = {
  kind: "message";
  reason: "cannot" | "unclear" | "rule" | "not-found" | "nothing" | "ask";
  text: string;
};
export type ProfileReply = { kind: "profile-edit"; edit: ProfileEditProposal; marks?: ReplyMarks } | ProfileMessage;

function profileLeftOut(details: readonly string[]): string {
  return leftOutText(details, "The assistant changes only the name, headline, about text, email, resume link and social links");
}

export const PROFILE_ASSISTANT_MESSAGES = {
  unclear: "The assistant could not prepare a profile change from that. Nothing was changed. Try rewording it.",
  photo: "The assistant cannot change the profile photo. Choose it in the Profile section. Nothing was changed.",
  deleteProfile: "The assistant cannot delete the profile. Use the Profile section. Nothing was changed.",
  noProfile:
    "There is no saved profile to change, and the assistant cannot create one. Open the Profile section. Nothing was changed.",
  nothing: nothingText("profile"),
  nameRequired: "The name cannot be empty. Nothing was changed.",
  headlineRequired: "The headline cannot be empty. Nothing was changed.",
  emailInvalid: "The email is not a valid address. Nothing was changed.",
  resumeInvalid: "The resume link is not a web address or a path starting with /. Nothing was changed.",
  rejected: "Nothing was changed.",
  saved: "Profile saved.",
  changed: "The profile changed since the proposal was made. Nothing was saved. Ask again for a fresh proposal.",
  gone: "The profile no longer exists. Nothing was saved.",
  notSaved: "The profile was not saved. Try again.",
  missing: (label: string): string => `"${label}" is not among the social links. Nothing was changed.`,
  socialInvalid: (label: string): string =>
    `${label === "" ? "A social link" : `The link "${label}"`} is not a full web address starting with "https://". Nothing was changed.`,
  leftOut: profileLeftOut,
};

function sameLinks(a: readonly SocialLink[], b: readonly SocialLink[]): boolean {
  return a.length === b.length && a.every((link, i) => link.label === b[i].label && link.url === b[i].url);
}

export function sameProfile(a: ProfileContent, b: ProfileContent): boolean {
  return (
    a.name === b.name &&
    a.headline === b.headline &&
    a.photo === b.photo &&
    a.email === b.email &&
    a.resumeLink === b.resumeLink &&
    a.about.length === b.about.length &&
    a.about.every((p, i) => p === b.about[i]) &&
    sameLinks(a.socialLinks, b.socialLinks)
  );
}

function strings(value: unknown, out: string[] = []): string[] {
  if (typeof value === "string") out.push(value);
  else if (Array.isArray(value)) value.forEach((item) => strings(item, out));
  else if (isObject(value)) Object.values(value).forEach((item) => strings(item, out));
  return out;
}

const LIST_MAX = 10;
const short = (list: readonly unknown[]): boolean => list.length <= LIST_MAX;
const filledWithin = (text: string, max: number): boolean => text.trim() !== "" && text.trim().length <= max;

function firstProblem(applied: ProfileContent): ProfileMessage | null {
  const checked = checkProfile(applied);
  if (checked.ok) return null;
  const { errors } = checked;
  const M = PROFILE_ASSISTANT_MESSAGES;
  if (errors.name) return message("rule", M.nameRequired);
  if (errors.headline) return message("rule", M.headlineRequired);
  if (errors.email) return message("rule", M.emailInvalid);
  if (errors.resumeLink) return message("rule", M.resumeInvalid);
  const index = errors.socialLinks.findIndex((problem) => problem !== undefined);
  if (index >= 0) return message("rule", M.socialInvalid(applied.socialLinks[index].label.trim()));
  return message("unclear", M.unclear);
}

// What the model may change, under set; a key it does not name makes the reply unclear.
const SET_SHAPE = partial({
  name: nullable(isString),
  headline: isString,
  email: nullable(isString),
  resumeLink: nullable(isString),
  addAbout: where(isStringList, (list) => short(list) && list.every((p) => filledWithin(p, 2000))),
  social: where(listOf(shape({ label: isString, url: nullable(isString) })), (list) => short(list) && list.every((link) => filledWithin(link.label, 100))),
  removeSocial: where(isStringList, (list) => short(list) && list.every((label) => label.trim() !== "")),
});

const READ = pick({ leftOut: optional(where(isStringList, (list) => list.length <= 5)), set: optional(SET_SHAPE) });

// How each key of a profile change is read from the owner's words.
const LINK_FACTS = { label: { fact: "name", row: "socialLinks" }, url: { fact: "exact", row: "socialLinks" } } as const;
const PROFILE_FACTS: FactsOf<typeof READ> = {
  leftOut: "plain",
  set: {
    name: "name",
    headline: "drafted",
    email: "exact",
    resumeLink: "exact",
    addAbout: { fact: "drafted", row: "about" },
    social: LINK_FACTS,
    removeSocial: { fact: "target", row: "socialLinks" },
  },
};

type SetValues = typeof SET_SHAPE extends Guard<infer T> ? T : never;
type SocialValue = NonNullable<SetValues["social"]>[number];

type ProfileContext = { instruction: string; today?: string; earlierFrom?: readonly FromEntry[] };

// The values of one object of the set; what stands under `set` changes the saved profile.
function readChange(facts: object, values: object, heard: Heard): ReadFactsResult & { set: Record<string, unknown> } {
  const read = readFacts({
    facts: { set: facts as Record<string, never> },
    values: { set: values },
    from: heard.from,
    earlier: heard.earlier,
    ownerWords: heard.instruction,
    today: heard.today,
    subject: "profile",
  });
  return { ...read, set: read.values.set as Record<string, unknown> };
}

type Missing = { facts: string[]; unread: { key: string; words: string }[] };

const FACT_ORDER = Object.keys(SUGGEST_FIELDS.profile);

// The reply quotes a social link's words under `social`, naming the link; they are the words of its label.
function labelEntries(entries: readonly FromEntry[]): FromEntry[] {
  return [...entries, ...entries.filter((entry) => entry.field === "social" && entry.value != null).map((entry) => ({ ...entry, field: "label" }))];
}

// The parts of the set that are absent or not understood, each under the name the question gives it.
function readSet(set: SetValues, heard: Heard): { set: SetValues; missing: Missing; worked: WorkedMark[] } {
  const { social = [], ...rest } = set;
  const read = readChange(PROFILE_FACTS.set as object, rest, heard);
  // A social link nothing names is asked about as a name.
  const named = (key: string): string => (key === "socialLinks" ? "name" : key);
  const nulled = (["name", "email", "resumeLink"] as const).filter((key) => set[key] === null);
  const absent = [...new Set([...read.absent, ...read.unread.map(({ key }) => key), ...nulled])];
  const facts = FACT_ORDER.filter((key) => absent.includes(key)).map(named);
  const unread = read.unread.map(({ key, words }) => ({ key: named(key), words }));
  const worked = [...read.worked];
  const links: SocialValue[] = [];
  const linkHeard: Heard = { ...heard, from: labelEntries(heard.from), earlier: labelEntries(heard.earlier) };
  for (const link of social) {
    const one = readChange(LINK_FACTS, link, linkHeard);
    // The link is what the reader returned: quoted words stand for a label the owner never said.
    const { label, url } = one.set;
    const address = typeof label === "string" ? `${label.trim().replace(/\s+/g, " ")} address` : "name";
    if (typeof label !== "string") facts.push(address);
    else if (typeof url !== "string") facts.push(address);
    unread.push(...one.unread.map(({ words }) => ({ key: address, words })));
    worked.push(...one.worked);
    if (typeof label === "string") links.push({ label, url: typeof url === "string" ? url : null });
  }
  return { set: { ...(read.set as SetValues), social: links }, missing: { facts, unread }, worked };
}

// The marks of the drafted texts, or null when one carries a figure or link with no basis.
function profileDraftMarks(set: SetValues, saved: ProfileContent, heard: Heard): WorkedMark[] | null {
  const texts: DraftText[] = [
    ...(set.headline === undefined ? [] : [{ key: "headline", text: set.headline }]),
    ...(set.addAbout ?? []).map((text) => ({ key: "addAbout", text })),
  ];
  const marks = draftMarks(texts, [saved.headline, ...saved.about].join("\n"), heard);
  return marks === null ? null : marks.map((mark) => (mark.key === "addAbout" ? { ...mark, key: "about" } : mark));
}

function readEdit(reply: ModelReply, saved: ProfileContent | null, context: ProfileContext): ProfileReply {
  const M = PROFILE_ASSISTANT_MESSAGES;
  return readGuarded(
    {
      parse: ({ value }) => (READ(value) ? value : null),
      texts: (parsed) => strings(parsed),
      unclear: message("unclear", M.unclear),
      build: (parsed, ctx): ProfileReply => {
        // A left-out detail the owner did not type is dropped.
        const leftOut = keptLeftOut(parsed.leftOut ?? [], ctx.instruction);
        return buildReply(parsed.set ?? {}, leftOut, saved, heardOf(ctx, reply.from));
      },
    },
    reply,
    context,
  );
}

// The saved profile with the change put on it, or the message that stops it.
function applyProfile(set: SetValues, saved: ProfileContent): ProfileContent | ProfileMessage {
  const { headline, addAbout = [], social = [], removeSocial = [] } = set;
  const { name, email, resumeLink } = set;
  const applied: ProfileContent = {
    ...saved,
    about: [...saved.about],
    socialLinks: saved.socialLinks.map((link) => ({ ...link })),
  };
  if (name !== undefined && name !== null) applied.name = name.trim();
  if (headline !== undefined) applied.headline = headline.trim();
  if (email !== undefined && email !== null) applied.email = email.trim();
  if (resumeLink !== undefined && resumeLink !== null) applied.resumeLink = resumeLink.trim();
  for (const label of removeSocial) {
    const key = normalise(label);
    if (!applied.socialLinks.some((link) => normalise(link.label) === key)) {
      return message("not-found", PROFILE_ASSISTANT_MESSAGES.missing(label));
    }
    applied.socialLinks = applied.socialLinks.filter((link) => normalise(link.label) !== key);
  }
  for (const link of social) {
    const key = normalise(link.label);
    const url = (link.url ?? "").trim();
    const existing = applied.socialLinks.find((item) => normalise(item.label) === key);
    if (existing) existing.url = url;
    else applied.socialLinks.push({ label: link.label.trim(), url });
  }
  for (const paragraph of addAbout) applied.about.push(paragraph.trim());
  return applied;
}

function buildReply(given: SetValues, leftOut: readonly string[], saved: ProfileContent | null, heard: Heard): ProfileReply {
  const M = PROFILE_ASSISTANT_MESSAGES;
  if (saved === null) return message("not-found", M.noProfile);
  const drafted = profileDraftMarks(given, saved, heard);
  if (drafted === null) return message("unclear", M.unclear);
  const { set, missing, worked } = readSet(given, heard);
  if (missing.facts.length > 0 || missing.unread.length > 0) {
    return message("ask", factQuestion("profile", null, missing.unread, missing.facts));
  }
  const applied = applyProfile(set, saved);
  if ("kind" in applied) return applied;
  const { headline, addAbout = [] } = set;

  if (sameProfile(applied, saved)) return message("nothing", M.nothing);
  const problem = firstProblem(applied);
  if (problem) return problem;
  const stated: Record<string, SuggestValue> = {};
  if (headline !== undefined) stated.headline = headline;
  if (addAbout.length > 0) stated.about = addAbout;
  const marks = [...worked, ...drafted];
  const suggested = suggestedBeside(suggestedKeys("profile", stated, heard.instruction), marks, stated, heard.instruction);
  return {
    kind: "profile-edit",
    edit: { before: saved, after: applied, note: leftOut.length > 0 ? M.leftOut(leftOut) : null, ...(suggested.length > 0 ? { suggested } : {}) },
    ...marksOf(marks),
  };
}

export function readProfileReply(
  reply: ModelReply,
  saved: ProfileContent | null,
  context: { instruction: string; today?: string; earlierFrom?: readonly FromEntry[] },
): ProfileReply {
  const M = PROFILE_ASSISTANT_MESSAGES;
  if (reply.kind === "profile-photo") return message("cannot", M.photo);
  if (reply.kind === "profile-delete") return message("cannot", M.deleteProfile);
  return readEdit(reply, saved, context);
}

// The saved profile is read only for a change; a failed read is not an unclear reply.
export const profileFamily: ReplyFamily<ProfileReply> = {
  // A reply cut off before its end is still read as a profile change.
  cutOffKinds: ["profile-edit"],
  facts: { "profile-edit": PROFILE_FACTS, "profile-photo": {}, "profile-delete": {} },
  async read(reply, ctx: ReaderContext) {
    return readProfileReply(reply, reply.kind === "profile-edit" ? await ctx.readProfileForAssistant() : null, ctx);
  },
};
