import { certificationsSection } from "@/lib/admin/assistantSectionCertifications";
import { experienceSection } from "@/lib/admin/assistantSectionExperience";
import { projectsSection } from "@/lib/admin/assistantSectionProjects";
import { techStackSection } from "@/lib/admin/assistantSectionTechStack";
import { subscriptionsSection } from "@/lib/admin/assistantSectionSubscriptions";
import { spendingCardsSection } from "@/lib/admin/assistantSectionSpendingCards";
import { spendingOffsetsSection } from "@/lib/admin/assistantSectionSpendingOffsets";
import { subscriptionTagsSection } from "@/lib/admin/assistantSectionSubscriptionTags";
import { DEFAULT_RULES } from "@/lib/admin/assistantSectionKit";
import type {
  EditWork,
  ListProblems,
  SectionDescriptor,
  SectionExtras,
  SectionRequired,
  SectionRules,
} from "@/lib/admin/assistantSectionKit";

// What each list section holds, how the assistant shows it and how it builds a checked change.
// A section is one descriptor (assistantSection*.ts); everything below reaches it through sectionOf and has no test on the
// section's name. Client-safe: it reads nothing and writes nothing.

// What a section's entry holds, read from its descriptor.
type ContentMap = { [S in keyof typeof SECTIONS]: (typeof SECTIONS)[S] extends Section<infer C> ? C : never };

export type ListSection = keyof typeof SECTIONS;
export type ContentOf<S extends ListSection> = ContentMap[S];
export type SectionContent = ContentOf<ListSection>;
export type ListItem = { id: string; content: SectionContent };


// A descriptor with its extras given their defaults: what the shared code reads.
export type Section<C> = SectionRequired<C> &
  Omit<SectionExtras<C>, "rules" | "problemRow"> & {
    rules: SectionRules<C>;
    problemRow(errorKey: string, newFrom: number): string | null;
  };

function resolve<C>(descriptor: SectionDescriptor<C>): Section<C> {
  const { extras = {}, ...required } = descriptor;
  return {
    ...required,
    ...extras,
    rules: { ...DEFAULT_RULES, ...extras.rules },
    problemRow: extras.problemRow ?? ((errorKey) => (required.rowKeys.includes(errorKey) ? errorKey : null)),
  };
}

// Each section's operations are typed by its own content. The members are declared as methods, so a section's operations are
// also operations on the union of every section's content, and a caller that holds a section name and content of that
// section (a pairing the types cannot follow across a variable name) reaches them through sectionOf without a cast.
// ADDING A SECTION: write its descriptor (assistantSection<Name>.ts) and add one line here; ListSection, ContentMap and
// LIST_SECTIONS follow from it, and so do the browser's reply checks and approval. Two more places need the section: the
// server folder's assistantBoard module (SECTION_READERS, how its entries are read; a type error until it is added) and the
// model's instruction text in the server folder's answer module, which must say what the model may send for the new section
// (its kind or section name and its keys; a test reads that text and fails while a kind or a section is missing from it).
const SECTIONS = {
  experience: resolve(experienceSection),
  projects: resolve(projectsSection),
  "tech-stack": resolve(techStackSection),
  certifications: resolve(certificationsSection),
  subscriptions: resolve(subscriptionsSection),
  "subscription-tags": resolve(subscriptionTagsSection),
  "spending-cards": resolve(spendingCardsSection),
  "spending-offsets": resolve(spendingOffsetsSection),
};

function isListSection(name: string): name is ListSection {
  return Object.hasOwn(SECTIONS, name);
}

export const LIST_SECTIONS: readonly ListSection[] = Object.keys(SECTIONS).filter(isListSection);

// The one way into a section.
export function sectionOf(section: ListSection): Section<SectionContent> {
  return SECTIONS[section];
}

export function sameSectionContent(section: ListSection, a: SectionContent, b: SectionContent): boolean {
  const { toData } = sectionOf(section);
  return JSON.stringify(toData(a)) === JSON.stringify(toData(b));
}

// The keys of the rows whose saved value differs. The card's Changed marks and the "nothing to change" reply both read this.
export function changedRowKeys(section: ListSection, before: SectionContent, after: SectionContent): string[] {
  const { rows } = sectionOf(section);
  const was = new Map(rows(before).map((row) => [row.key, row.raw]));
  return rows(after)
    .filter((row) => was.get(row.key) !== row.raw)
    .map((row) => row.key);
}

// Maps the section's own errors to the rows. Tool errors count only for tools from index newFrom on.
function problemsOfErrors(d: Section<SectionContent>, errors: Record<string, string | undefined>, newFrom: number): ListProblems {
  const problems: ListProblems = {};
  for (const [key, message] of Object.entries(errors)) {
    if (message === undefined) continue;
    const row = d.problemRow(key, newFrom);
    if (row !== null && problems[row] === undefined) problems[row] = message;
  }
  return problems;
}

// The first row's problem when a unique-name section already holds the name (the section's duplicate text), else none.
function uniqueNameProblem(d: Section<SectionContent>, content: SectionContent, others: readonly ListItem[]): ListProblems {
  const row = d.rowKeys[0];
  if (!d.rules.uniqueName || !others.some((entry) => d.sameEntry(entry.content, content))) return {};
  return { [row]: d.duplicate?.(content) ?? `A ${d.noun} named "${d.label(content)}" is already in the list.` };
}

export function buildAdd(
  section: ListSection,
  fields: Record<string, unknown>,
  entries: readonly ListItem[],
): { content: SectionContent; problems: ListProblems; duplicates: string[] } {
  const d = sectionOf(section);
  const result = d.check(d.blank(fields));
  const duplicates: string[] = [];
  if (!d.rules.uniqueName && entries.some((entry) => d.sameEntry(entry.content, result.content))) {
    duplicates.push(d.duplicate?.(result.content) ?? `A ${d.noun} named "${d.label(result.content)}" is already in the list.`);
  }
  const problems = problemsOfErrors(d, result.errors, 0);
  const taken = uniqueNameProblem(d, result.content, entries);
  return { content: result.content, problems: { ...taken, ...problems }, duplicates };
}

export function buildEdit(
  section: ListSection,
  before: SectionContent,
  set: Record<string, unknown>,
  entries: readonly ListItem[] = [],
  selfId: string | null = null,
): { after: SectionContent; problems: ListProblems; duplicates: string[]; missing: string | null } {
  const d = sectionOf(section);
  const { working, newFrom, duplicates, missing }: EditWork<SectionContent> = d.edit(before, set);
  const result = d.check(working);
  const shown = d.rules.shownProblems(problemsOfErrors(d, result.errors, newFrom), changedRowKeys(section, before, result.content));
  const taken = uniqueNameProblem(d, result.content, entries.filter((entry) => entry.id !== selfId));
  const problems = { ...taken, ...shown };
  // A field the edit did not set keeps its stored value, spacing included: the save's trimming is not a change.
  const baseline = d.trim(d.edit(before, {}).working);
  return { after: d.keepStored(before, result.content, baseline), problems, duplicates, missing };
}
