import { LIST_SECTIONS, sectionOf } from "@/lib/admin/assistantListSections";
import type { ListSection } from "@/lib/admin/assistantListSections";
import { fieldKeys } from "@/lib/admin/assistantSectionKit";
import { isObject } from "@/lib/admin/wire";

// A section may be named by kinds of its own (cert-add, sub-edit, ...) with flat keys: its descriptor says which
// (modelKinds) and its fields say the keys. This is the one place they are read as the list kinds, with the section fixed.

type ListKind = "list-add" | "list-edit" | "list-delete";
type Mapped = { kind: ListKind; section: ListSection; add: readonly string[]; set: readonly string[] };

function mappedKinds(section: ListSection): [string, Mapped][] {
  const { modelKinds, fields } = sectionOf(section);
  if (modelKinds === undefined) return [];
  const add = fieldKeys(fields, "add");
  const set = modelKinds.flattenSet === true ? fieldKeys(fields, "set") : [];
  return [
    [modelKinds.add, { kind: "list-add", section, add, set: [] }],
    [modelKinds.edit, { kind: "list-edit", section, add: [], set }],
    [modelKinds.delete, { kind: "list-delete", section, add: [], set: [] }],
  ];
}

const KIND_SECTIONS: Record<string, Mapped> = Object.fromEntries(LIST_SECTIONS.flatMap(mappedKinds));

// Every kind the model may send for a list change, those of certifications and subscriptions included.
export const listKinds: readonly string[] = ["list-add", "list-edit", "list-delete", ...Object.keys(KIND_SECTIONS)];

// Whether the model names a section's changes with kinds of its own (cert-add, sub-edit, ...) instead of naming it with section.
export function namedByKind(section: ListSection): boolean {
  return sectionOf(section).modelKinds !== undefined;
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
  // A change that flattens its set reads only the keys the section knows; the rest of the set is left out.
  if (mapped.set.length > 0 && isObject(parsed.set)) {
    const set: Record<string, unknown> = {};
    for (const key of mapped.set) {
      if (parsed.set[key] !== undefined) set[key] = parsed.set[key];
    }
    return { body: { ...parsed, kind: mapped.kind, section, set }, fixed: section };
  }
  return { body: { ...parsed, kind: mapped.kind, section }, fixed: section };
}
