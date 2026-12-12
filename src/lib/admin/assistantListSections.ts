import { CERT_MESSAGES, certificationBadgeText, certificationLinkText, certificationToData, checkCertification, certificationShape, type CertificationContent } from "@/lib/admin/certifications";
import {
  checkExperience,
  experienceEditorFromData,
  experienceFromData,
  experienceLabel,
  experienceShape,
  experienceToData,
  type ExperienceContent,
} from "@/lib/admin/experience";
import { normalise } from "@/lib/admin/assistantText";
import { NONE_TEXT } from "@/lib/admin/list";
import { formatMonth } from "@/lib/admin/months";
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
import {
  checkTechCategory,
  techFromData,
  techLabel,
  techShape,
  techToData,
  type TechCategoryContent,
  type TechItem,
} from "@/lib/admin/techstack";
import { isObject } from "@/lib/admin/wire";

// What each list section holds, how the assistant shows it and how it builds a checked change.
// Client-safe: it reads nothing and writes nothing.

export type ListSection = "experience" | "projects" | "tech-stack" | "certifications";
export type SectionContent = ExperienceContent | ProjectContent | TechCategoryContent | CertificationContent;
export type ListItem = { id: string; content: SectionContent };
export type ListProblems = Record<string, string>;

export const LIST_SECTIONS: readonly ListSection[] = ["experience", "projects", "tech-stack", "certifications"];

// How a section's reply is read where the sections differ; the reader in assistantLists.ts has no section tests of its own.
export type SectionRules = {
  // A name that normalises to nothing counts as typed only when it is blank.
  strictNames: boolean;
  // A delete reply's leftOut is read and checked like an add's.
  leftOutOnDelete: boolean;
  // Add fields that must be present as text.
  requiredAdd: readonly string[];
};

const RULES: Record<ListSection, SectionRules> = {
  experience: { strictNames: false, leftOutOnDelete: false, requiredAdd: [] },
  projects: { strictNames: false, leftOutOnDelete: false, requiredAdd: [] },
  "tech-stack": { strictNames: false, leftOutOnDelete: false, requiredAdd: [] },
  certifications: { strictNames: true, leftOutOnDelete: true, requiredAdd: ["name"] },
};

export function rulesOf(section: ListSection): SectionRules {
  return RULES[section];
}

export function nounOf(section: ListSection): string {
  if (section === "experience") return "experience entry";
  if (section === "projects") return "project";
  if (section === "certifications") return "certification";
  return "tech stack category";
}

export function labelOf(section: ListSection, content: SectionContent): string {
  if (section === "experience") return experienceLabel(content as ExperienceContent);
  if (section === "projects") return projectLabel(content as ProjectContent);
  if (section === "certifications") return (content as CertificationContent).name;
  return techLabel(content as TechCategoryContent);
}

export function nameOf(section: ListSection, content: SectionContent): string {
  if (section === "experience") return (content as ExperienceContent).title;
  if (section === "projects") return (content as ProjectContent).title;
  if (section === "certifications") return (content as CertificationContent).name;
  return (content as TechCategoryContent).category;
}

export function namesOf(section: ListSection, content: SectionContent): string[] {
  if (section === "experience") {
    const x = content as ExperienceContent;
    return [x.title, x.company, `${x.title} at ${x.company}`];
  }
  return [nameOf(section, content)];
}

function orNone(text: string): string {
  return text.trim() === "" ? NONE_TEXT : text;
}

export function rowsOf(
  section: ListSection,
  content: SectionContent,
): { key: string; label: string; value: string; raw?: string }[] {
  if (section === "certifications") {
    const c = content as CertificationContent;
    return [
      { key: "name", label: "Name", value: orNone(c.name), raw: c.name },
      { key: "url", label: "Link", value: certificationLinkText(c), raw: c.url },
      { key: "icon", label: "Badge", value: certificationBadgeText(c, null), raw: c.icon },
    ];
  }
  if (section === "experience") {
    const x = content as ExperienceContent;
    const current = x.current === true;
    return [
      { key: "title", label: "Title", value: orNone(x.title) },
      { key: "company", label: "Company", value: orNone(x.company) },
      { key: "startMonth", label: "Start month", value: orNone(formatMonth(x.startMonth ?? "")) },
      { key: "endMonth", label: "End month", value: current ? NONE_TEXT : orNone(formatMonth(x.endMonth ?? "")) },
      { key: "current", label: "Current job", value: current ? "yes" : "no" },
      { key: "description", label: "Description", value: orNone(x.description) },
      { key: "details", label: "Detail lines", value: x.details.length === 0 ? NONE_TEXT : x.details.join("; ") },
    ];
  }
  if (section === "projects") {
    const p = content as ProjectContent;
    return [
      { key: "title", label: "Title", value: orNone(p.title) },
      { key: "description", label: "Short description", value: projectDescriptionText(p) },
      { key: "tech", label: "Tech", value: projectTechText(p) },
      { key: "github", label: "GitHub link", value: orNone(p.github) },
      { key: "demo", label: "Demo link", value: orNone(p.demo) },
    ];
  }
  const t = content as TechCategoryContent;
  return [
    { key: "category", label: "Category", value: orNone(t.category) },
    { key: "tools", label: "Tools", value: t.tools.length === 0 ? NONE_TEXT : t.tools.map((tool) => tool.name).join(", ") },
  ];
}

export function deletionRowsOf(section: ListSection, content: SectionContent): { label: string; value: string }[] {
  if (section === "certifications") {
    const c = content as CertificationContent;
    return [
      { label: "Link", value: certificationLinkText(c) },
      { label: "Badge", value: certificationBadgeText(c, null) },
    ];
  }
  if (section === "experience") {
    const x = content as ExperienceContent;
    return [
      { label: "Company", value: orNone(x.company) },
      { label: "Period", value: orNone(x.duration) },
      { label: "Description", value: orNone(x.description) },
    ];
  }
  if (section === "projects") {
    const p = content as ProjectContent;
    return [
      { label: "Short description", value: projectDescriptionText(p) },
      { label: "Tech", value: projectTechText(p) },
      { label: "GitHub link", value: orNone(p.github) },
      { label: "Demo link", value: orNone(p.demo) },
    ];
  }
  const t = content as TechCategoryContent;
  return [{ label: "Tools", value: t.tools.length === 0 ? NONE_TEXT : t.tools.map((tool) => tool.name).join(", ") }];
}

function toData(section: ListSection, content: SectionContent): unknown {
  if (section === "experience") return experienceToData(content as ExperienceContent);
  if (section === "projects") return projectToData(content as ProjectContent);
  if (section === "certifications") return certificationToData(content as CertificationContent);
  return techToData(content as TechCategoryContent);
}

export function sameSectionContent(section: ListSection, a: SectionContent, b: SectionContent): boolean {
  return JSON.stringify(toData(section, a)) === JSON.stringify(toData(section, b));
}

const OWN_KEYS: Record<ListSection, readonly string[]> = {
  experience: ["year", "title", "company", "duration", "description", "details", "startMonth", "endMonth", "current"],
  projects: ["title", "shortDesc", "description", "tech", "github", "demo"],
  "tech-stack": ["category", "tools"],
  certifications: ["name", "icon", "url"],
};

export function parseSectionContent(section: ListSection, value: unknown): SectionContent | null {
  if (!isObject(value)) return null;
  if (!Object.keys(value).every((key) => OWN_KEYS[section].includes(key))) return null;
  if (section === "tech-stack" && Array.isArray(value.tools)) {
    for (const tool of value.tools) {
      if (!isObject(tool) || !Object.keys(tool).every((key) => key === "name" || key === "icon")) return null;
    }
  }
  if (section === "experience") return experienceShape(value);
  if (section === "projects") return projectShape(value);
  if (section === "certifications") return certificationShape(value);
  return techShape(value);
}

function sameName(a: string, b: string): boolean {
  return normalise(a) === normalise(b);
}

function strings(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : [];
}

function text(value: unknown): string {
  return typeof value === "string" ? value : "";
}

function trimmed(section: ListSection, content: SectionContent): SectionContent {
  if (section === "experience") {
    const x = content as ExperienceContent;
    return {
      ...x,
      year: x.year.trim(),
      title: x.title.trim(),
      company: x.company.trim(),
      duration: x.duration.trim(),
      description: x.description.trim(),
      details: x.details.map((line) => line.trim()).filter((line) => line !== ""),
    };
  }
  if (section === "projects") {
    const p = content as ProjectContent;
    return {
      title: p.title.trim(),
      shortDesc: p.shortDesc.trim(),
      description: p.description.map((line) => line.trim()).filter((line) => line !== ""),
      tech: p.tech.map((name) => name.trim()).filter((name) => name !== ""),
      github: p.github.trim(),
      demo: p.demo.trim(),
    };
  }
  if (section === "certifications") {
    const c = content as CertificationContent;
    return { name: c.name.trim(), icon: c.icon.trim(), url: c.url.trim() };
  }
  const t = content as TechCategoryContent;
  return { category: t.category.trim(), tools: t.tools.map((tool) => ({ name: tool.name.trim(), icon: tool.icon.trim() })) };
}

type Errors = Record<string, string | undefined>;
type Checked = { content: SectionContent; errors: Errors };

function runCheck(section: ListSection, working: SectionContent): Checked {
  if (section === "experience") {
    const result = checkExperience(working as ExperienceContent);
    return result.ok ? { content: result.content, errors: {} } : { content: trimmed(section, working), errors: result.errors };
  }
  if (section === "projects") {
    const result = checkProject(working as ProjectContent);
    return result.ok ? { content: result.content, errors: {} } : { content: trimmed(section, working), errors: result.errors };
  }
  if (section === "certifications") {
    const result = checkCertification(working as CertificationContent);
    if (result.ok) return { content: result.content, errors: {} };
    // An empty badge reads as an invalid path, as on the Certifications editor's save.
    const errors: Errors = { ...result.errors };
    if (errors.icon === CERT_MESSAGES.iconRequired) errors.icon = CERT_MESSAGES.iconInvalid;
    return { content: trimmed(section, working), errors };
  }
  const result = checkTechCategory(working as TechCategoryContent);
  return result.ok ? { content: result.content, errors: {} } : { content: trimmed(section, working), errors: result.errors };
}

const ROW_KEYS: Record<ListSection, readonly string[]> = {
  experience: ["title", "company", "description", "startMonth", "endMonth"],
  projects: ["title", "github", "demo"],
  "tech-stack": ["category"],
  certifications: ["name", "icon", "url"],
};

// Maps the section's own errors to the rows. Tool errors count only for tools from index newFrom on.
function problemsOfErrors(section: ListSection, errors: Errors, newFrom: number): ListProblems {
  const problems: ListProblems = {};
  for (const [key, message] of Object.entries(errors)) {
    if (message === undefined) continue;
    if (ROW_KEYS[section].includes(key)) {
      problems[key] = message;
      continue;
    }
    if (section !== "tech-stack") continue;
    const match = /^tools\.(\d+)\.(name|icon)$/.exec(key);
    if (match !== null && Number(match[1]) >= newFrom && problems.tools === undefined) problems.tools = message;
  }
  return problems;
}

function duplicateOfEntry(section: ListSection, content: SectionContent, entries: readonly ListItem[]): boolean {
  if (section === "experience") {
    const x = content as ExperienceContent;
    return entries.some((entry) => {
      const e = entry.content as ExperienceContent;
      return sameName(e.title, x.title) && sameName(e.company, x.company);
    });
  }
  const name = nameOf(section, content);
  return entries.some((entry) => sameName(nameOf(section, entry.content), name));
}

export function buildAdd(
  section: ListSection,
  fields: Record<string, unknown>,
  entries: readonly ListItem[],
): { content: SectionContent; problems: ListProblems; duplicates: string[] } {
  let working: SectionContent;
  if (section === "experience") {
    working = {
      year: "",
      title: text(fields.title),
      company: text(fields.company),
      duration: "",
      description: text(fields.description),
      details: strings(fields.details),
      startMonth: text(fields.start),
      endMonth: text(fields.end),
      current: fields.current === true,
    };
  } else if (section === "certifications") {
    working = { name: text(fields.name), icon: text(fields.badge), url: text(fields.link) };
  } else if (section === "projects") {
    working = {
      title: text(fields.title),
      shortDesc: text(fields.description),
      description: [],
      tech: strings(fields.tech),
      github: text(fields.github),
      demo: text(fields.demo),
    };
  } else {
    working = { category: text(fields.category), tools: strings(fields.tools).map((name) => ({ name, icon: "" })) };
  }
  const checked = runCheck(section, working);
  const duplicates: string[] = [];
  if (duplicateOfEntry(section, checked.content, entries)) {
    duplicates.push(`A ${nounOf(section)} named "${labelOf(section, checked.content)}" is already in the list.`);
  }
  return { content: checked.content, problems: problemsOfErrors(section, checked.errors, 0), duplicates };
}

function monthMode(before: ExperienceContent, set: Record<string, unknown>): boolean {
  return (
    typeof before.startMonth === "string" ||
    set.start !== undefined ||
    set.end !== undefined ||
    set.current !== undefined
  );
}

function workingExperience(before: ExperienceContent, set: Record<string, unknown>): ExperienceContent {
  const month = monthMode(before, set);
  const base: ExperienceContent = month
    ? experienceEditorFromData(experienceToData(before))
    : experienceFromData(experienceToData(before));
  const working: ExperienceContent = { ...base, details: [...base.details] };
  if (set.title !== undefined) working.title = text(set.title);
  if (set.company !== undefined) working.company = text(set.company);
  if (set.description !== undefined) working.description = text(set.description);
  working.details.push(...strings(set.addDetails));
  if (month) {
    if (set.start !== undefined) working.startMonth = text(set.start);
    if (set.end !== undefined) {
      working.endMonth = text(set.end);
      working.current = false;
    }
    if (set.current === true) {
      working.current = true;
      working.endMonth = "";
    } else if (set.current === false) {
      working.current = false;
    }
  }
  return working;
}

function removeNames<T>(items: readonly T[], names: readonly string[], nameOfItem: (item: T) => string): { kept: T[]; missing: string | null } {
  const missing = names.find((name) => !items.some((item) => sameName(nameOfItem(item), name))) ?? null;
  const kept = items.filter((item) => !names.some((name) => sameName(nameOfItem(item), name)));
  return { kept, missing };
}

export function buildEdit(
  section: ListSection,
  before: SectionContent,
  set: Record<string, unknown>,
): { after: SectionContent; problems: ListProblems; duplicates: string[]; missing: string | null } {
  const duplicates: string[] = [];
  let missing: string | null = null;
  let working: SectionContent;
  let newFrom = 0;
  if (section === "experience") {
    working = workingExperience(before as ExperienceContent, set);
  } else if (section === "certifications") {
    const c = before as CertificationContent;
    const after: CertificationContent = {
      name: set.name !== undefined ? text(set.name).trim() : c.name,
      icon: set.badge !== undefined ? text(set.badge).trim() : c.icon,
      url: set.link !== undefined ? text(set.link).trim() : c.url,
    };
    // The change keeps the fields it did not set as stored, and checks only the fields it did change.
    const problems: ListProblems = {};
    const all = problemsOfErrors(section, runCheck(section, after).errors, 0);
    for (const field of ["name", "icon", "url"] as const) {
      const message = all[field];
      if (message !== undefined && after[field] !== c[field]) problems[field] = message;
    }
    return { after, problems, duplicates, missing };
  } else if (section === "projects") {
    const p = before as ProjectContent;
    const removed = removeNames(p.tech, strings(set.removeTech), (name) => name);
    missing = removed.missing;
    const added = strings(set.addTech).map((name) => name.trim());
    const tech = [...removed.kept];
    for (const name of added) {
      if (tech.some((existing) => sameName(existing, name))) {
        duplicates.push(`The tech name "${name}" is already in the project.`);
      }
      tech.push(name);
    }
    working = {
      ...p,
      title: set.title !== undefined ? text(set.title) : p.title,
      shortDesc: set.description !== undefined ? text(set.description) : p.shortDesc,
      github: set.github !== undefined ? text(set.github) : p.github,
      demo: set.demo !== undefined ? text(set.demo) : p.demo,
      tech,
    };
  } else {
    const t = before as TechCategoryContent;
    const removed = removeNames<TechItem>(t.tools, strings(set.removeTools), (tool) => tool.name);
    missing = removed.missing;
    const tools: TechItem[] = [...removed.kept];
    newFrom = tools.length;
    for (const raw of strings(set.addTools)) {
      const name = raw.trim();
      if (tools.some((tool) => sameName(tool.name, name))) {
        duplicates.push(`The tool "${name}" is already in the category.`);
      }
      tools.push({ name, icon: "" });
    }
    working = { category: set.category !== undefined ? text(set.category) : t.category, tools };
  }
  const checked = runCheck(section, working);
  const problems: ListProblems = problemsOfErrors(section, checked.errors, newFrom);
  return { after: checked.content, problems, duplicates, missing };
}
