import {
  checkProject,
  projectDescriptionText,
  projectFromData,
  projectLabel,
  projectShape,
  projectTechText,
  projectToData,
  type ProjectContent,
} from "@/lib/admin/projects";
import { isObject } from "@/lib/admin/wire";
import { DEFAULT_LIST_UNCLEAR, checked, keysWithin, keepFields, lines, orNone, removeNames, sameName, strings, text } from "@/lib/admin/assistantSectionKit";
import type { SectionDescriptor } from "@/lib/admin/assistantSectionKit";

const KEYS = ["title", "shortDesc", "description", "tech", "github", "demo"] as const;

function trim(p: ProjectContent): ProjectContent {
  return {
    title: p.title.trim(),
    shortDesc: p.shortDesc.trim(),
    description: p.description.map((line) => line.trim()).filter((line) => line !== ""),
    tech: p.tech.map((name) => name.trim()).filter((name) => name !== ""),
    github: p.github.trim(),
    demo: p.demo.trim(),
  };
}

export const projectsSection: SectionDescriptor<ProjectContent> = {
  noun: "project",
  article: "a",
  holds: "only its title, short description, tech names and two links",
  unclear: DEFAULT_LIST_UNCLEAR,
  endpoint: "/api/admin/projects/",
  fields: [
    { key: "title", kind: "text", role: "name", fact: "name", on: "both", nullOnAdd: true },
    { key: "description", kind: "text", role: "prose", fact: "drafted", on: "both" },
    { key: "github", kind: "text", role: "link", fact: "exact", on: "both", nullOnAdd: true },
    { key: "demo", kind: "text", role: "link", fact: "exact", on: "both", nullOnAdd: true },
    { key: "tech", kind: "list", role: "plain", fact: "name", on: "add" },
    { key: "addTech", kind: "list", role: "name", fact: { fact: "name", row: "tech" }, on: "set" },
    { key: "removeTech", kind: "list", role: "name", fact: { fact: "name", row: "tech" }, on: "set" },
  ],
  rowKeys: ["title", "github", "demo"],
  label: projectLabel,
  name: (p) => p.title,
  names: (p) => [p.title],
  rows: (p) => [
    { key: "title", label: "Title", value: orNone(p.title), raw: p.title.trim() },
    { key: "description", label: "Short description", value: projectDescriptionText(p), raw: p.shortDesc.trim() },
    { key: "tech", label: "Tech", value: projectTechText(p), raw: lines(p.tech) },
    { key: "github", label: "GitHub link", value: orNone(p.github), raw: p.github.trim() },
    { key: "demo", label: "Demo link", value: orNone(p.demo), raw: p.demo.trim() },
  ],
  deletionRows: (p) => [
    { label: "Short description", value: projectDescriptionText(p) },
    { label: "Tech", value: projectTechText(p) },
    { label: "GitHub link", value: orNone(p.github) },
    { label: "Demo link", value: orNone(p.demo) },
  ],
  toData: projectToData,
  fromData: projectFromData,
  parse: (value) => (isObject(value) && keysWithin(value, KEYS) ? projectShape(value) : null),
  trim,
  check: (working) => checked(checkProject(working), working, trim),
  blank: (fields) => ({
    title: text(fields.title),
    shortDesc: text(fields.description),
    description: [],
    tech: strings(fields.tech),
    github: text(fields.github),
    demo: text(fields.demo),
  }),
  sameEntry: (a, b) => sameName(a.title, b.title),
  edit: (p, set) => {
    const duplicates: string[] = [];
    const removed = removeNames(p.tech, strings(set.removeTech), (name) => name);
    const tech = [...removed.kept];
    for (const name of strings(set.addTech).map((raw) => raw.trim())) {
      if (tech.some((existing) => sameName(existing, name))) duplicates.push(`The tech name "${name}" is already in the project.`);
      tech.push(name);
    }
    const working: ProjectContent = {
      ...p,
      title: set.title !== undefined ? text(set.title) : p.title,
      shortDesc: set.description !== undefined ? text(set.description) : p.shortDesc,
      github: set.github !== undefined ? text(set.github) : p.github,
      demo: set.demo !== undefined ? text(set.demo) : p.demo,
      tech,
    };
    return { working, newFrom: 0, duplicates, missing: removed.missing };
  },
  prose: (p, key) => (key === "description" ? p.shortDesc : ""),
  keepStored: (before, after, baseline) => keepFields(before, after, baseline, KEYS),
};
