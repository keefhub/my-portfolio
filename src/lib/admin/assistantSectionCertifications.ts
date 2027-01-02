import {
  CERT_MESSAGES,
  certificationBadgeText,
  certificationFromData,
  certificationLinkText,
  certificationShape,
  certificationToData,
  checkCertification,
  type CertificationContent,
} from "@/lib/admin/certifications";
import { hasOnlyKeys, isObject } from "@/lib/admin/wire";
import { checked, keepFields, keysWithin, orNone, sameName, text } from "@/lib/admin/assistantSectionKit";
import type { Errors, SectionDescriptor } from "@/lib/admin/assistantSectionKit";

const KEYS = ["name", "icon", "url"] as const;

function trim(c: CertificationContent): CertificationContent {
  return { name: c.name.trim(), icon: c.icon.trim(), url: c.url.trim() };
}

export const certificationsSection: SectionDescriptor<CertificationContent> = {
  noun: "certification",
  article: "a",
  holds: "no issue date or other extra detail",
  unclear: "The assistant could not prepare a certification change from that. Nothing was changed. Try rewording it.",
  endpoint: "/api/admin/certifications/",
  fields: [
    { key: "name", kind: "text", role: "name", fact: "name", on: "both" },
    { key: "link", kind: "text", role: "link", fact: { fact: "exact", row: "url" }, on: "both", nullOnAdd: true },
    { key: "badge", kind: "text", role: "link", fact: { fact: "exact", row: "icon" }, on: "both", nullOnAdd: true },
  ],
  rowKeys: KEYS,
  label: (c) => c.name,
  name: (c) => c.name,
  names: (c) => [c.name],
  rows: (c) => [
    { key: "name", label: "Name", value: orNone(c.name), raw: c.name.trim() },
    { key: "url", label: "Link", value: certificationLinkText(c), raw: c.url.trim() },
    { key: "icon", label: "Badge", value: certificationBadgeText(c, null), raw: c.icon.trim() },
  ],
  deletionRows: (c) => [
    { label: "Link", value: certificationLinkText(c) },
    { label: "Badge", value: certificationBadgeText(c, null) },
  ],
  toData: certificationToData,
  fromData: certificationFromData,
  // The browser requires all three keys, as it always did; certificationShape alone would read a missing one as empty.
  parse: (value) => (isObject(value) && hasOnlyKeys(value, [...KEYS]) ? certificationShape(value) : null),
  trim,
  check: (working) => {
    const result = checkCertification(working);
    const out = checked(result, working, trim);
    // An empty badge reads as an invalid path, as on the Certifications editor's save.
    if (out.errors.icon !== CERT_MESSAGES.iconRequired) return out;
    const errors: Errors = { ...out.errors, icon: CERT_MESSAGES.iconInvalid };
    return { content: out.content, errors };
  },
  blank: (fields) => ({ name: text(fields.name), icon: text(fields.badge), url: text(fields.link) }),
  sameEntry: (a, b) => sameName(a.name, b.name),
  edit: (c, set) => ({
    working: {
      name: set.name !== undefined ? text(set.name) : c.name,
      icon: set.badge !== undefined ? text(set.badge) : c.icon,
      url: set.link !== undefined ? text(set.link) : c.url,
    },
    newFrom: 0,
    duplicates: [],
    missing: null,
  }),
  prose: () => "",
  keepStored: (before, after, baseline) => keepFields(before, after, baseline, KEYS),
  extras: {
    modelKinds: { add: "cert-add", edit: "cert-edit", delete: "cert-delete" },
    rules: {
      // A certification name is only the model's own words, so a name made of nothing but symbols must not pass as typed.
      typing: "strict",
      // A certification delete reply may carry leftOut details, which are checked like an add's.
      leftOutOnDelete: true,
      // A certification needs a name on add; the other sections can be added from whatever is given.
      requiredAdd: ["name"],
      // The browser takes a certification's problems on name, icon and url only, as it did before the assistant held other lists.
      acceptsProblems: (problems) => keysWithin(problems, KEYS),
      // A stored certification link or badge that is already invalid must not block a change to another field.
      shownProblems: (problems, changedKeys) => Object.fromEntries(Object.entries(problems).filter(([key]) => changedKeys.includes(key))),
    },
  },
};
