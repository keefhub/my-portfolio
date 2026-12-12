import type { ListSection } from "@/lib/admin/assistantListSections";
import { isObject } from "@/lib/admin/wire";

// The model names a certification change and a subscription change with kinds of their own (cert-add, sub-edit, ...) and
// flat keys. This is the one place they are read as the list kinds of those sections, with the section fixed.

type ListKind = "list-add" | "list-edit" | "list-delete";
type Mapped = { section: ListSection; add: readonly string[]; set: readonly string[] };

const KIND_SECTIONS: Record<string, Mapped & { kind: ListKind }> = {
  "cert-add": { kind: "list-add", section: "certifications", add: ["name", "link", "badge"], set: [] },
  "cert-edit": { kind: "list-edit", section: "certifications", add: [], set: [] },
  "cert-delete": { kind: "list-delete", section: "certifications", add: [], set: [] },
  "sub-add": { kind: "list-add", section: "subscriptions", add: ["name", "price", "currency", "period", "day", "month"], set: [] },
  "sub-edit": { kind: "list-edit", section: "subscriptions", add: [], set: ["name", "price", "currency", "period", "day", "month"] },
  "sub-delete": { kind: "list-delete", section: "subscriptions", add: [], set: [] },
};

// Every kind the model may send for a list change, those of certifications and subscriptions included.
export const listKinds: readonly string[] = ["list-add", "list-edit", "list-delete", ...Object.keys(KIND_SECTIONS)];

// Whether the model names a section's changes with kinds of its own (cert-add, sub-edit, ...) instead of naming it with section.
export function namedByKind(section: ListSection): boolean {
  return Object.values(KIND_SECTIONS).some((mapped) => mapped.section === section);
}

// The section a model kind belongs to by its own name, or null for the kinds that name their section.
export function kindSection(kind: string | null | undefined): ListSection | null {
  return kind === null || kind === undefined ? null : (KIND_SECTIONS[kind]?.section ?? null);
}

export type ParsedListReply = { body: Record<string, unknown>; fixed: ListSection | null };

export function parsedReply(parsed: unknown): ParsedListReply | null {
  if (!isObject(parsed)) return null;
  const kind = typeof parsed.kind === "string" ? parsed.kind : "";
  const mapped = Object.hasOwn(KIND_SECTIONS, kind) ? KIND_SECTIONS[kind] : undefined;
  if (mapped === undefined) return { body: parsed, fixed: null };
  const { section } = mapped;
  if (mapped.kind === "list-add") {
    const fields: Record<string, unknown> = {};
    for (const key of mapped.add) {
      if (parsed[key] !== undefined) fields[key] = parsed[key];
    }
    return { body: { kind: mapped.kind, section, fields, leftOut: parsed.leftOut }, fixed: section };
  }
  // A subscription change reads only the keys it knows; the rest of the set is left out as before.
  if (mapped.set.length > 0 && isObject(parsed.set)) {
    const set: Record<string, unknown> = {};
    for (const key of mapped.set) {
      if (parsed.set[key] !== undefined) set[key] = parsed.set[key];
    }
    return { body: { ...parsed, kind: mapped.kind, section, set }, fixed: section };
  }
  return { body: { ...parsed, kind: mapped.kind, section }, fixed: section };
}
