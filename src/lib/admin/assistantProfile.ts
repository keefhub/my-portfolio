import { checkProfile, type ProfileContent, type SocialLink } from "@/lib/admin/profile";
import { leftOut as leftOutText, normalise } from "@/lib/admin/assistantText";
import { hasForeignEmojiIn, message, nothingText, readSafely, typedChecks } from "@/lib/admin/assistantReader";
import { isObject, isString, isStringList, listOf, optional, partial, pick, shape, where } from "@/lib/admin/wire";

// Turns the model's reply about the profile into a checked proposal or a plain message.
// Client-safe: it reads nothing, writes nothing and logs nothing.

export type ProfileEditProposal = { before: ProfileContent; after: ProfileContent; note: string | null };

export type ProfileMessage = {
  kind: "message";
  reason: "cannot" | "unclear" | "rule" | "not-found" | "nothing";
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
    `${label === "" ? "A social link" : `The link "${label}"`} is not a full web address starting with https://. Nothing was changed.`,
  leftOut: profileLeftOut,
};

export const profileKinds: readonly string[] = ["profile-edit", "profile-photo", "profile-delete"];
// The one profile kind a reply that was cut off before its end is still read as.
export const PROFILE_CUT_OFF_KIND = "profile-edit";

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
    name: where(isString, named),
    headline: where(isString, named),
    email: where(isString, exact),
    resumeLink: where(isString, exact),
    addAbout: where(isStringList, (list) => short(list) && list.every((p) => p.trim() !== "" && p.trim().length <= 2000 && prose(p, instruction))),
    social: where(listOf(shape({ label: isString, url: isString })), (list) => short(list) && list.every((link) => link.label.trim() !== "" && link.label.trim().length <= 100 && named(link.label) && exact(link.url))),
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

const READ = pick({ leftOut: optional(where(isStringList, (list) => list.length <= 5)), set: optional(isObject) });

function readEdit(parsed: unknown, saved: ProfileContent | null, instruction: string): ProfileReply {
  const M = PROFILE_ASSISTANT_MESSAGES;
  if (!isObject(parsed)) return message("unclear", M.unclear);
  if (hasForeignEmojiIn(strings(parsed), instruction)) return message("unclear", M.unclear);
  if (!READ(parsed)) return message("unclear", M.unclear);
  const leftOut = parsed.leftOut ?? [];
  if (!typedChecks(instruction, "lenient").leftOut(leftOut)) return message("unclear", M.unclear);
  const set = parsed.set ?? {};
  if (!setGuard(instruction)(set)) return message("unclear", M.unclear);
  const { name, headline, email, resumeLink, addAbout = [], social = [], removeSocial = [] } = set;
  if (saved === null) return message("not-found", M.noProfile);

  const applied: ProfileContent = {
    ...saved,
    about: [...saved.about],
    socialLinks: saved.socialLinks.map((link) => ({ ...link })),
  };
  if (name !== undefined) applied.name = name.trim();
  if (headline !== undefined) applied.headline = headline.trim();
  if (email !== undefined) applied.email = email.trim();
  if (resumeLink !== undefined) applied.resumeLink = resumeLink.trim();
  for (const label of removeSocial) {
    const key = normalise(label);
    if (!applied.socialLinks.some((link) => normalise(link.label) === key)) return message("not-found", M.missing(label));
    applied.socialLinks = applied.socialLinks.filter((link) => normalise(link.label) !== key);
  }
  for (const link of social) {
    const key = normalise(link.label);
    const url = link.url.trim();
    const existing = applied.socialLinks.find((item) => normalise(item.label) === key);
    if (existing) existing.url = url;
    else applied.socialLinks.push({ label: link.label.trim(), url });
  }
  for (const paragraph of addAbout) applied.about.push(paragraph.trim());

  if (sameProfile(applied, saved)) return message("nothing", M.nothing);
  const problem = firstProblem(applied);
  if (problem) return problem;
  return {
    kind: "profile-edit",
    edit: { before: saved, after: applied, note: leftOut.length > 0 ? M.leftOut(leftOut) : null },
  };
}

export function readProfileReply(
  reply: { kind: string | null; value: unknown },
  saved: ProfileContent | null,
  context: { instruction: string },
): ProfileReply {
  return readSafely((): ProfileReply => {
    if (reply.kind === "profile-photo") return message("cannot", PROFILE_ASSISTANT_MESSAGES.photo);
    if (reply.kind === "profile-delete") return message("cannot", PROFILE_ASSISTANT_MESSAGES.deleteProfile);
    return readEdit(reply.value, saved, context.instruction);
  }, message("unclear", PROFILE_ASSISTANT_MESSAGES.unclear));
}
