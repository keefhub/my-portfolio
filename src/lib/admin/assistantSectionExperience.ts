import {
  checkExperience,
  experienceEditorFromData,
  experienceFromData,
  experienceLabel,
  experienceShape,
  experienceToData,
  type ExperienceContent,
} from "@/lib/admin/experience";
import { NONE_TEXT } from "@/lib/admin/list";
import { formatMonth } from "@/lib/admin/months";
import { isObject } from "@/lib/admin/wire";
import { DEFAULT_LIST_UNCLEAR, checked, keysWithin, keepFields, lines, orNone, sameName, strings, text } from "@/lib/admin/assistantSectionKit";
import type { SectionDescriptor } from "@/lib/admin/assistantSectionKit";

const KEYS = ["year", "title", "company", "duration", "description", "details", "startMonth", "endMonth", "current"] as const;

function trim(x: ExperienceContent): ExperienceContent {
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

function monthMode(before: ExperienceContent, set: Record<string, unknown>): boolean {
  return typeof before.startMonth === "string" || set.start !== undefined || set.end !== undefined || set.current !== undefined;
}

export const experienceSection: SectionDescriptor<ExperienceContent> = {
  noun: "experience entry",
  article: "an",
  holds: "only its title, company, months, description and detail lines",
  unclear: DEFAULT_LIST_UNCLEAR,
  endpoint: "/api/admin/experience/",
  fields: [
    { key: "title", kind: "text", role: "name", fact: "name", on: "both", nullOnAdd: true },
    { key: "company", kind: "text", role: "name", fact: "name", on: "both", nullOnAdd: true },
    { key: "description", kind: "text", role: "prose", fact: "drafted", on: "both" },
    { key: "start", kind: "month", role: "month", fact: { fact: "month", row: "startMonth" }, on: "both", nullOnAdd: true },
    { key: "end", kind: "month", role: "month", fact: { fact: "month", row: "endMonth" }, on: "both", nullOnAdd: true },
    { key: "current", kind: "flag", role: "current", fact: "choice", on: "both" },
    { key: "details", kind: "list", role: "prose", fact: "drafted", on: "add" },
    { key: "addDetails", kind: "list", role: "prose", fact: { fact: "drafted", row: "details" }, on: "set" },
  ],
  rowKeys: ["title", "company", "description", "startMonth", "endMonth"],
  label: experienceLabel,
  name: (x) => x.title,
  names: (x) => [x.title, x.company, `${x.title} at ${x.company}`],
  rows: (x) => {
    const current = x.current === true;
    return [
      { key: "title", label: "Title", value: orNone(x.title), raw: x.title.trim() },
      { key: "company", label: "Company", value: orNone(x.company), raw: x.company.trim() },
      { key: "startMonth", label: "Start month", value: orNone(formatMonth(x.startMonth ?? "")), raw: (x.startMonth ?? "").trim() },
      {
        key: "endMonth",
        label: "End month",
        value: current ? NONE_TEXT : orNone(formatMonth(x.endMonth ?? "")),
        raw: current ? "" : (x.endMonth ?? "").trim(),
      },
      { key: "current", label: "Current job", value: current ? "yes" : "no", raw: String(current) },
      { key: "description", label: "Description", value: orNone(x.description), raw: x.description.trim() },
      { key: "details", label: "Detail lines", value: x.details.length === 0 ? NONE_TEXT : x.details.join("; "), raw: lines(x.details) },
    ];
  },
  deletionRows: (x) => [
    { label: "Company", value: orNone(x.company) },
    { label: "Period", value: orNone(x.duration) },
    { label: "Description", value: orNone(x.description) },
  ],
  toData: experienceToData,
  fromData: experienceFromData,
  parse: (value) => (isObject(value) && keysWithin(value, KEYS) ? experienceShape(value) : null),
  trim,
  check: (working) => checked(checkExperience(working), working, trim),
  blank: (fields) => ({
    year: "",
    title: text(fields.title),
    company: text(fields.company),
    duration: "",
    description: text(fields.description),
    details: strings(fields.details),
    startMonth: text(fields.start),
    endMonth: text(fields.end),
    current: fields.current === true,
  }),
  sameEntry: (a, b) => sameName(a.title, b.title) && sameName(a.company, b.company),
  edit: (before, set) => {
    const month = monthMode(before, set);
    const base: ExperienceContent = month ? experienceEditorFromData(experienceToData(before)) : experienceFromData(experienceToData(before));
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
    return { working, newFrom: 0, duplicates: [], missing: null };
  },
  prose: (x, key) => (key === "description" ? x.description : key === "details" ? x.details.join(" ") : ""),
  keepStored: (before, after, baseline) => keepFields(before, after, baseline, KEYS),
};
