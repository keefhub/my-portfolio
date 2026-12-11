import { checkProfile, type ProfileContent, type SocialLink } from "@/lib/admin/profile";
import { isObject } from "@/lib/admin/wire";

// Turns the model's reply about the profile into a checked proposal or a plain message.
// Client-safe: it reads nothing, writes nothing and logs nothing.

export type ProfileEditProposal = { before: ProfileContent; after: ProfileContent; note: string | null };

export type ProfileMessage = {
  kind: "message";
  reason: "cannot" | "unclear" | "rule" | "not-found" | "nothing";
  text: string;
};
export type ProfileReply = { kind: "profile-edit"; edit: ProfileEditProposal } | ProfileMessage;

function leftOutText(details: readonly string[]): string {
  const quoted = details.map((detail) => `"${detail}"`);
  const list = quoted.length === 1 ? quoted[0] : `${quoted.slice(0, -1).join(", ")} and ${quoted[quoted.length - 1]}`;
  return `The assistant changes only the name, headline, about text, email, resume link and social links, so ${list} ${quoted.length === 1 ? "is" : "are"} left out.`;
}

export const PROFILE_ASSISTANT_MESSAGES = {
  unclear: "The assistant could not prepare a profile change from that. Nothing was changed. Try rewording it.",
  photo: "The assistant cannot change the profile photo. Choose it in the Profile section. Nothing was changed.",
  deleteProfile: "The assistant cannot delete the profile. Use the Profile section. Nothing was changed.",
  noProfile:
    "There is no saved profile to change, and the assistant cannot create one. Open the Profile section. Nothing was changed.",
  nothing: "That would not change the profile. Nothing was changed.",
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
    `${label === "" ? "A social link" : `The link "${label}"`} is not a full web address starting with https://. Nothing was changed.`,
  leftOut: leftOutText,
};

type Kind = "profile-edit" | "profile-photo" | "profile-delete";
const KINDS: readonly string[] = ["profile-edit", "profile-photo", "profile-delete"];
const CUT_OFF_START = '{"kind":"profile-edit"';

export function profileKind(text: string): Kind | null {
  try {
    const trimmed = text.trim();
    try {
      const parsed: unknown = JSON.parse(trimmed);
      return isObject(parsed) && typeof parsed.kind === "string" && KINDS.includes(parsed.kind)
        ? (parsed.kind as Kind)
        : null;
    } catch {
      return trimmed.startsWith(CUT_OFF_START) ? "profile-edit" : null;
    }
  } catch {
    return null;
  }
}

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

function normalise(text: string): string {
  return text.replace(/[©®™]/g, "").replace(/\s+/g, " ").trim().toLowerCase();
}
function named(value: string, instruction: string): boolean {
  const v = normalise(value);
  return v === "" || normalise(instruction).includes(v);
}
function exact(value: string, instruction: string): boolean {
  const v = value.trim();
  return v === "" || instruction.includes(v);
}
function hasForeignEmoji(text: string, instruction: string): boolean {
  for (const ch of text) {
    if (/\p{Extended_Pictographic}/u.test(ch) && !"©®™".includes(ch) && !instruction.includes(ch)) return true;
  }
  return false;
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

function stringList(value: unknown): string[] | null {
  return Array.isArray(value) && value.every((item) => typeof item === "string") ? (value as string[]) : null;
}

type Delta = {
  name?: string;
  headline?: string;
  email?: string;
  resumeLink?: string;
  addAbout: string[];
  social: SocialLink[];
  removeSocial: string[];
};

const SET_KEYS = ["name", "headline", "email", "resumeLink", "addAbout", "social", "removeSocial"];

function readDelta(set: unknown, instruction: string): Delta | null {
  if (!isObject(set)) return null;
  if (!Object.keys(set).every((key) => SET_KEYS.includes(key))) return null;
  const delta: Delta = { addAbout: [], social: [], removeSocial: [] };
  for (const key of ["name", "headline"] as const) {
    if (key in set) {
      const value = set[key];
      if (typeof value !== "string" || !named(value, instruction)) return null;
      delta[key] = value;
    }
  }
  for (const key of ["email", "resumeLink"] as const) {
    if (key in set) {
      const value = set[key];
      if (typeof value !== "string" || !exact(value, instruction)) return null;
      delta[key] = value;
    }
  }
  if ("addAbout" in set) {
    const list = stringList(set.addAbout);
    if (
      list === null ||
      list.length > 10 ||
      !list.every((p) => p.trim() !== "" && p.trim().length <= 2000 && prose(p, instruction))
    ) {
      return null;
    }
    delta.addAbout = list;
  }
  if ("social" in set) {
    const list = set.social;
    if (!Array.isArray(list) || list.length > 10) return null;
    for (const item of list) {
      if (!isObject(item) || Object.keys(item).length !== 2) return null;
      const { label, url } = item;
      if (typeof label !== "string" || typeof url !== "string") return null;
      if (label.trim() === "" || label.trim().length > 100) return null;
      if (!named(label, instruction) || !exact(url, instruction)) return null;
      delta.social.push({ label, url });
    }
  }
  if ("removeSocial" in set) {
    const list = stringList(set.removeSocial);
    if (list === null || list.length > 10 || !list.every((label) => label.trim() !== "" && named(label, instruction))) {
      return null;
    }
    delta.removeSocial = list;
  }
  return delta;
}

function message(reason: ProfileMessage["reason"], text: string): ProfileMessage {
  return { kind: "message", reason, text };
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

function readEdit(text: string, saved: ProfileContent | null, instruction: string): ProfileReply {
  const M = PROFILE_ASSISTANT_MESSAGES;
  let parsed: unknown;
  try {
    parsed = JSON.parse(text.trim());
  } catch {
    return message("unclear", M.unclear);
  }
  if (!isObject(parsed)) return message("unclear", M.unclear);
  if (strings(parsed).some((s) => hasForeignEmoji(s, instruction))) return message("unclear", M.unclear);
  const leftOut = "leftOut" in parsed ? stringList(parsed.leftOut) : [];
  if (
    leftOut === null ||
    leftOut.length > 5 ||
    !leftOut.every((d) => d.trim() !== "" && d.length <= 200 && named(d, instruction))
  ) {
    return message("unclear", M.unclear);
  }
  const delta = readDelta("set" in parsed ? parsed.set : {}, instruction);
  if (delta === null) return message("unclear", M.unclear);
  if (saved === null) return message("not-found", M.noProfile);

  const applied: ProfileContent = {
    ...saved,
    about: [...saved.about],
    socialLinks: saved.socialLinks.map((link) => ({ ...link })),
  };
  if (delta.name !== undefined) applied.name = delta.name.trim();
  if (delta.headline !== undefined) applied.headline = delta.headline.trim();
  if (delta.email !== undefined) applied.email = delta.email.trim();
  if (delta.resumeLink !== undefined) applied.resumeLink = delta.resumeLink.trim();
  for (const label of delta.removeSocial) {
    const key = normalise(label);
    if (!applied.socialLinks.some((link) => normalise(link.label) === key)) return message("not-found", M.missing(label));
    applied.socialLinks = applied.socialLinks.filter((link) => normalise(link.label) !== key);
  }
  for (const link of delta.social) {
    const key = normalise(link.label);
    const url = link.url.trim();
    const existing = applied.socialLinks.find((item) => normalise(item.label) === key);
    if (existing) existing.url = url;
    else applied.socialLinks.push({ label: link.label.trim(), url });
  }
  for (const paragraph of delta.addAbout) applied.about.push(paragraph.trim());

  if (sameProfile(applied, saved)) return message("nothing", M.nothing);
  const problem = firstProblem(applied);
  if (problem) return problem;
  return {
    kind: "profile-edit",
    edit: { before: saved, after: applied, note: leftOut.length > 0 ? M.leftOut(leftOut) : null },
  };
}

export function readProfileReply(
  text: string,
  saved: ProfileContent | null,
  context: { instruction: string },
): ProfileReply {
  try {
    const kind = profileKind(text);
    if (kind === "profile-photo") return message("cannot", PROFILE_ASSISTANT_MESSAGES.photo);
    if (kind === "profile-delete") return message("cannot", PROFILE_ASSISTANT_MESSAGES.deleteProfile);
    return readEdit(text, saved, context.instruction);
  } catch {
    return message("unclear", PROFILE_ASSISTANT_MESSAGES.unclear);
  }
}
