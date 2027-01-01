import { MONTH_NAMES_SHORT } from "./calendar";
import { currentMonthUtc, formatMonth, isMonthText } from "./months";
import type { ListCheck } from "./list";

const DURATION_PATTERN =
  /^([A-Za-z]{3})\s+(\d{4})\s*[-\u2013\u2014]\s*(?:([A-Za-z]{3})\s+(\d{4})|(present))$/i;

export const EXPERIENCE_COLLECTION: string = "experience";

export type ExperienceContent = {
  year: string;
  title: string;
  company: string;
  duration: string;
  description: string;
  details: string[];
  startMonth?: string;
  endMonth?: string;
  current?: boolean;
};

export type ExperienceMonths = { startMonth: string; endMonth: string; current: boolean };

export const EXPERIENCE_MESSAGES = {
  yearRequired: "Year is required",
  titleRequired: "Title is required",
  companyRequired: "Company is required",
  durationRequired: "Duration is required",
  descriptionRequired: "Description is required",
  emptyList: "No experience entries yet.",
  startRequired: "Start month is required",
  endRequired: "End month is required",
  startInvalid: "Start month is not a valid month",
  endInvalid: "End month is not a valid month",
  endBeforeStart: "The end month cannot be before the start",
  startAfterEnd: "The start month cannot be after the end",
  monthInFuture: "Months in the future cannot be chosen",
};

export function experienceYearText(content: ExperienceContent): string {
  return content.duration.trim() === "" ? content.year : `${content.year} (${content.duration})`;
}

export function emptyExperience(): ExperienceContent {
  return { year: "", title: "", company: "", duration: "", description: "", details: [] };
}

function monthIndex(name: string): number {
  return MONTH_NAMES_SHORT.findIndex((m) => m.toLowerCase() === name.toLowerCase());
}

function monthTextOf(name: string, year: string): string | null {
  const i = monthIndex(name);
  if (i < 0) return null;
  const text = `${year}-${String(i + 1).padStart(2, "0")}`;
  return isMonthText(text) ? text : null;
}

export function experienceDurationText(
  startMonth: string,
  endMonth: string,
  current: boolean,
): string {
  const end = current ? "present" : formatMonth(endMonth);
  return `${formatMonth(startMonth)} \u2013 ${end}`;
}

export function recogniseExperienceMonths(
  year: string,
  duration: string,
  now?: Date,
): ExperienceMonths | null {
  if (!/^[1-9]\d{3}$/.test(year.trim())) return null;
  const m = DURATION_PATTERN.exec(duration.trim());
  if (m === null) return null;
  const startMonth = monthTextOf(m[1], m[2]);
  if (startMonth === null) return null;
  const limit = currentMonthUtc(now);
  if (startMonth > limit) return null;
  if (m[5] !== undefined) return { startMonth, endMonth: "", current: true };
  const endMonth = monthTextOf(m[3], m[4]);
  if (endMonth === null || endMonth > limit || endMonth < startMonth) return null;
  return { startMonth, endMonth, current: false };
}

export function newExperience(): ExperienceContent {
  return { ...emptyExperience(), startMonth: "", endMonth: "", current: false };
}

export function experienceMonthReason(
  field: "start" | "end",
  month: string,
  content: ExperienceContent,
  now?: Date,
): string | null {
  if (month > currentMonthUtc(now)) return EXPERIENCE_MESSAGES.monthInFuture;
  const start = content.startMonth ?? "";
  const end = content.endMonth ?? "";
  if (field === "end") {
    return isMonthText(start) && month < start ? EXPERIENCE_MESSAGES.endBeforeStart : null;
  }
  return content.current !== true && isMonthText(end) && month > end
    ? EXPERIENCE_MESSAGES.startAfterEnd
    : null;
}

export function experienceEditorFromData(data: unknown, now?: Date): ExperienceContent {
  const content = experienceFromData(data);
  if (content.startMonth !== undefined && isMonthText(content.startMonth)) {
    const current = content.current === true;
    const end = content.endMonth ?? "";
    return {
      ...content,
      endMonth: current || !isMonthText(end) ? "" : end,
      current,
    };
  }
  const found = recogniseExperienceMonths(content.year, content.duration, now);
  const base: ExperienceContent = {
    year: content.year,
    title: content.title,
    company: content.company,
    duration: content.duration,
    description: content.description,
    details: content.details,
  };
  return { ...base, ...(found ?? { startMonth: "", endMonth: "", current: false }) };
}

export function checkExperience(input: ExperienceContent, now?: Date): ListCheck<ExperienceContent> {
  const content: ExperienceContent = {
    year: input.year.trim(),
    title: input.title.trim(),
    company: input.company.trim(),
    duration: input.duration.trim(),
    description: input.description.trim(),
    details: input.details.map((d) => d.trim()).filter((d) => d !== ""),
  };
  const errors: Record<string, string> = {};
  const panel = input.startMonth !== undefined;
  const start = input.startMonth ?? "";
  const end = input.endMonth ?? "";
  const current = input.current === true;

  if (!panel) {
    if (content.year === "") errors.year = EXPERIENCE_MESSAGES.yearRequired;
  }
  if (content.title === "") errors.title = EXPERIENCE_MESSAGES.titleRequired;
  if (content.company === "") errors.company = EXPERIENCE_MESSAGES.companyRequired;
  if (!panel && content.duration === "") errors.duration = EXPERIENCE_MESSAGES.durationRequired;
  if (content.description === "") errors.description = EXPERIENCE_MESSAGES.descriptionRequired;

  if (panel) {
    const limit = currentMonthUtc(now);
    if (start === "") {
      if (end !== "" || current || content.year === "" || content.duration === "") {
        errors.startMonth = EXPERIENCE_MESSAGES.startRequired;
      }
    } else if (!isMonthText(start)) {
      errors.startMonth = EXPERIENCE_MESSAGES.startInvalid;
    } else if (start > limit) {
      errors.startMonth = EXPERIENCE_MESSAGES.monthInFuture;
    } else if (!current) {
      if (end === "") errors.endMonth = EXPERIENCE_MESSAGES.endRequired;
      else if (!isMonthText(end)) errors.endMonth = EXPERIENCE_MESSAGES.endInvalid;
      else if (end > limit) errors.endMonth = EXPERIENCE_MESSAGES.monthInFuture;
      else if (end < start) errors.endMonth = EXPERIENCE_MESSAGES.endBeforeStart;
    }
    if (start !== "" && errors.startMonth === undefined && errors.endMonth === undefined) {
      content.startMonth = start;
      content.endMonth = current ? "" : end;
      content.current = current;
      content.year = start.slice(0, 4);
      content.duration = experienceDurationText(start, content.endMonth, current);
    }
  }
  if (Object.keys(errors).length > 0) return { ok: false, errors };
  return { ok: true, content };
}

export function experienceShape(input: unknown): ExperienceContent | null {
  if (typeof input !== "object" || input === null || Array.isArray(input)) return null;
  const d = input as Record<string, unknown>;
  const text = (v: unknown): string | null => {
    if (v === undefined) return "";
    return typeof v === "string" ? v : null;
  };
  const year = text(d.year);
  const title = text(d.title);
  const company = text(d.company);
  const duration = text(d.duration);
  const description = text(d.description);
  if (
    year === null ||
    title === null ||
    company === null ||
    duration === null ||
    description === null
  ) {
    return null;
  }
  let details: string[] = [];
  if (d.details !== undefined) {
    if (!Array.isArray(d.details) || !d.details.every((x) => typeof x === "string")) return null;
    details = [...(d.details as string[])];
  }
  const shaped: ExperienceContent = { year, title, company, duration, description, details };
  if (d.startMonth !== undefined) {
    if (typeof d.startMonth !== "string") return null;
    shaped.startMonth = d.startMonth;
  }
  if (d.endMonth !== undefined) {
    if (typeof d.endMonth !== "string") return null;
    shaped.endMonth = d.endMonth;
  }
  if (d.current !== undefined) {
    if (typeof d.current !== "boolean") return null;
    shaped.current = d.current;
  }
  return shaped;
}

export function experienceFromData(data: unknown): ExperienceContent {
  if (typeof data !== "object" || data === null) return emptyExperience();
  const d = data as Record<string, unknown>;
  const text = (v: unknown): string => (typeof v === "string" ? v : "");
  const content: ExperienceContent = {
    year: text(d.year),
    title: text(d.title),
    company: text(d.company),
    duration: text(d.duration),
    description: text(d.description),
    details: Array.isArray(d.details)
      ? d.details.filter((x): x is string => typeof x === "string")
      : [],
  };
  if (typeof d.startMonth === "string" && d.startMonth !== "") {
    content.startMonth = d.startMonth;
    content.endMonth = text(d.endMonth);
    content.current = d.current === true;
  }
  return content;
}

export function experienceToData(content: ExperienceContent): Record<string, unknown> {
  const data: Record<string, unknown> = {
    year: content.year,
    title: content.title,
    company: content.company,
    duration: content.duration,
    description: content.description,
    details: [...content.details],
  };
  if (typeof content.startMonth === "string" && content.startMonth !== "") {
    data.startMonth = content.startMonth;
    data.endMonth = content.current === true ? "" : (content.endMonth ?? "");
    data.current = content.current === true;
  }
  return data;
}

export function experienceLabel(content: ExperienceContent): string {
  return `${content.title} at ${content.company}`;
}
