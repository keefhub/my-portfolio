import {
  checkTechCategory,
  techFromData,
  techLabel,
  techShape,
  techToData,
  type TechCategoryContent,
  type TechItem,
} from "@/lib/admin/techstack";
import { NONE_TEXT } from "@/lib/admin/list";
import { isObject } from "@/lib/admin/wire";
import { DEFAULT_LIST_UNCLEAR, checked, keysWithin, keepFields, orNone, removeNames, sameName, strings, text } from "@/lib/admin/assistantSectionKit";
import type { SectionDescriptor } from "@/lib/admin/assistantSectionKit";

const KEYS = ["category", "tools"] as const;

function trim(t: TechCategoryContent): TechCategoryContent {
  return { category: t.category.trim(), tools: t.tools.map((tool) => ({ name: tool.name.trim(), icon: tool.icon.trim() })) };
}

function toolNames(t: TechCategoryContent): string {
  return t.tools.length === 0 ? NONE_TEXT : t.tools.map((tool) => tool.name).join(", ");
}

export const techStackSection: SectionDescriptor<TechCategoryContent> = {
  noun: "tech stack category",
  article: "a",
  holds: "only a category name and tool names",
  unclear: DEFAULT_LIST_UNCLEAR,
  endpoint: "/api/admin/tech-stack/",
  fields: [
    { key: "category", kind: "text", role: "name", fact: "name", on: "both", nullOnAdd: true },
    { key: "tools", kind: "list", role: "plain", fact: "name", on: "add" },
    { key: "addTools", kind: "list", role: "name", fact: { fact: "name", row: "tools" }, on: "set" },
    { key: "removeTools", kind: "list", role: "name", fact: { fact: "name", row: "tools" }, on: "set" },
  ],
  rowKeys: ["category"],
  label: techLabel,
  name: (t) => t.category,
  names: (t) => [t.category],
  rows: (t) => [
    { key: "category", label: "Category", value: orNone(t.category), raw: t.category.trim() },
    {
      key: "tools",
      label: "Tools",
      value: toolNames(t),
      raw: JSON.stringify(t.tools.map((tool) => ({ name: tool.name.trim(), icon: tool.icon.trim() }))),
    },
  ],
  deletionRows: (t) => [{ label: "Tools", value: toolNames(t) }],
  toData: techToData,
  fromData: techFromData,
  parse: (value) => {
    if (!isObject(value) || !keysWithin(value, KEYS)) return null;
    if (Array.isArray(value.tools)) {
      for (const tool of value.tools) {
        if (!isObject(tool) || !keysWithin(tool, ["name", "icon"])) return null;
      }
    }
    return techShape(value);
  },
  trim,
  check: (working) => checked(checkTechCategory(working), working, trim),
  blank: (fields) => ({ category: text(fields.category), tools: strings(fields.tools).map((name) => ({ name, icon: "" })) }),
  sameEntry: (a, b) => sameName(a.category, b.category),
  edit: (t, set) => {
    const duplicates: string[] = [];
    const removed = removeNames<TechItem>(t.tools, strings(set.removeTools), (tool) => tool.name);
    const tools: TechItem[] = [...removed.kept];
    const newFrom = tools.length;
    for (const raw of strings(set.addTools)) {
      const name = raw.trim();
      if (tools.some((tool) => sameName(tool.name, name))) duplicates.push(`The tool "${name}" is already in the category.`);
      tools.push({ name, icon: "" });
    }
    const working: TechCategoryContent = { category: set.category !== undefined ? text(set.category) : t.category, tools };
    return { working, newFrom, duplicates, missing: removed.missing };
  },
  prose: () => "",
  keepStored: (before, after, baseline) => keepFields(before, after, baseline, KEYS),
  extras: {
    // A tool's name or badge error shows on the Tools row, for the tools the edit added only.
    problemRow: (errorKey, newFrom) => {
      if (errorKey === "category") return errorKey;
      const match = /^tools\.(\d+)\.(name|icon)$/.exec(errorKey);
      return match !== null && Number(match[1]) >= newFrom ? "tools" : null;
    },
  },
};
