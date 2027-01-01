import { checkProfile, type ProfileContent, type SocialLink } from "@/lib/admin/profile";
import { leftOut as leftOutText, normalise } from "@/lib/admin/assistantText";
import { message, nothingText, readGuarded, typedChecks } from "@/lib/admin/assistantReader";
import type { ModelReply } from "@/lib/admin/assistantParse";
import type { ReaderContext, ReplyFamily } from "@/lib/admin/assistantFamily";
import { isObject, isString, isStringList, listOf, nullable, optional, partial, pick, shape, where, type Guard } from "@/lib/admin/wire";
import { missingFacts, suggestedKeys, type SuggestValue } from "@/lib/admin/assistantSuggest";
import { missingQuestion } from "@/lib/admin/assistantQuestion";

// Turns the model's reply about the profile into a checked proposal or a plain message.
// Client-safe: it reads nothing, writes nothing and logs nothing.

export type ProfileEditProposal = { before: ProfileContent; after: ProfileContent; note: string | null; suggested?: string[] };

export type ProfileMessage = {
  kind: "message";
  reason: "cannot" | "unclear" | "rule" | "not-found" | "nothing" | "ask";
  text: string;
};
export type ProfileReply = { kind: "profile-edit"; edit: ProfileEditProposal } | ProfileMessage;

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

const profileKinds: readonly string[] = ["profile-edit", "profile-photo", "profile-delete"];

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

function prose(text: string, instruction: string): boolean {
  const digits = text.match(/\d+/g) ?? [];
  const urls = text.match(/https?:\/\/\S+/g) ?? [];
  return [...digits, ...urls].every((part) => instruction.includes(part));
}

function strings(value: unknown, out: string[] = []): string[] {
  if (typeof value === "string") out.push(value);
  else if (Array.isArray(value)) value.forEach((item) => strings(item, out));
  else if (isObject(value)) Object.values(value).forEach((item) => strings(item, out));
  return out;
}

const LIST_MAX = 10;
const short = (list: readonly unknown[]): boolean => list.length <= LIST_MAX;

// What the model may change, under set, with every value typed in the instruction; a key it does not name makes the reply unclear.
function setGuard(instruction: string) {
  const { named, exact } = typedChecks(instruction, "lenient");
  const labelOk = (label: string): boolean => label.trim() !== "" && named(label);
  return partial({
    name: nullable(where(isString, named)),
    headline: where(isString, (text) => prose(text, instruction)),
    email: nullable(where(isString, exact)),
    resumeLink: nullable(where(isString, exact)),
    addAbout: where(isStringList, (list) => short(list) && list.every((p) => p.trim() !== "" && p.trim().length <= 2000 && prose(p, instruction))),
    social: where(listOf(shape({ label: isString, url: nullable(isString) })), (list) => short(list) && list.every((link) => link.label.trim() !== "" && link.label.trim().length <= 100 && named(link.label) && (link.url === null || exact(link.url)))),
    removeSocial: where(isStringList, (list) => short(list) && list.every(labelOk)),
  });
}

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

// The shape of the keys a set may hold, before any of them is checked against the instruction (setGuard does that).
const SET_SHAPE = partial({
  name: nullable(isString),
  headline: isString,
  email: nullable(isString),
  resumeLink: nullable(isString),
  addAbout: isStringList,
  social: listOf(shape({ label: isString, url: nullable(isString) })),
  removeSocial: isStringList,
});

const READ = pick({ leftOut: optional(where(isStringList, (list) => list.length <= 5)), set: optional(SET_SHAPE) });

function readEdit(reply: ModelReply, saved: ProfileContent | null, instruction: string): ProfileReply {
  const M = PROFILE_ASSISTANT_MESSAGES;
  return readGuarded(
    {
      parse: ({ value }) => (READ(value) ? value : null),
      texts: (parsed) => strings(parsed),
      typed: ({ leftOut = [], set = {} }, ctx) => typedChecks(ctx.instruction, "lenient").leftOut(leftOut) && setGuard(ctx.instruction)(set),
      unclear: message("unclear", M.unclear),
      build: (parsed, ctx): ProfileReply => buildReply(parsed.set ?? {}, parsed.leftOut ?? [], saved, ctx.instruction),
    },
    reply,
    { instruction },
  );
}

type SetValues = typeof SET_SHAPE extends Guard<infer T> ? T : never;

function buildReply(set: SetValues, leftOut: readonly string[], saved: ProfileContent | null, instruction: string): ProfileReply {
  const M = PROFILE_ASSISTANT_MESSAGES;
  const { headline, addAbout = [], social = [], removeSocial = [] } = set;
  if (saved === null) return message("not-found", M.noProfile);
  const nulled = (["name", "email", "resumeLink"] as const).filter((key) => Object.hasOwn(set, key) && set[key] === null);
  const facts = [
    ...missingFacts("profile", { name: set.name, email: set.email, resumeLink: set.resumeLink }, nulled),
    ...social.filter((link) => link.url === null).map((link) => `${link.label.trim().replace(/\s+/g, " ")} address`),
  ];
  if (facts.length > 0) return message("ask", missingQuestion("profile", null, facts));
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
    if (!applied.socialLinks.some((link) => normalise(link.label) === key)) return message("not-found", M.missing(label));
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

  if (sameProfile(applied, saved)) return message("nothing", M.nothing);
  const problem = firstProblem(applied);
  if (problem) return problem;
  const stated: Record<string, SuggestValue> = {};
  if (headline !== undefined) stated.headline = headline;
  if (addAbout.length > 0) stated.about = addAbout;
  const suggested = suggestedKeys("profile", stated, instruction);
  return {
    kind: "profile-edit",
    edit: { before: saved, after: applied, note: leftOut.length > 0 ? M.leftOut(leftOut) : null, ...(suggested.length > 0 ? { suggested } : {}) },
  };
}

export function readProfileReply(reply: ModelReply, saved: ProfileContent | null, context: { instruction: string }): ProfileReply {
  const M = PROFILE_ASSISTANT_MESSAGES;
  if (reply.kind === "profile-photo") return message("cannot", M.photo);
  if (reply.kind === "profile-delete") return message("cannot", M.deleteProfile);
  return readEdit(reply, saved, context.instruction);
}

// The saved profile is read only for a change; a failed read is not an unclear reply.
export const profileFamily: ReplyFamily<ProfileReply> = {
  kinds: profileKinds,
  // A reply cut off before its end is still read as a profile change.
  cutOffKinds: ["profile-edit"],
  async read(reply, ctx: ReaderContext) {
    return readProfileReply(reply, reply.kind === "profile-edit" ? await ctx.readProfileForAssistant() : null, ctx);
  },
};
