import "server-only";
import { tagOf, type MoneyData } from "@/lib/admin/assistantMoneyData";
import type { ListItem, ListSection, SectionContent } from "@/lib/admin/assistantListSections";
import type { BoardData } from "@/lib/admin/assistantTaskState";
import {
  certificationFromData,
  certificationShape,
  certificationToData,
  checkCertification,
  type CertificationContent,
} from "@/lib/admin/certifications";
import {
  checkExperience,
  experienceFromData,
  experienceShape,
  experienceToData,
  type ExperienceContent,
} from "@/lib/admin/experience";
import { checkProject, projectFromData, projectShape, projectToData, type ProjectContent } from "@/lib/admin/projects";
import {
  checkTechCategory,
  techFromData,
  techShape,
  techToData,
  type TechCategoryContent,
} from "@/lib/admin/techstack";
import type { ProfileContent } from "@/lib/admin/profile";
import { cashCurrency, CASH_SOURCE, type SpendingAmount } from "@/lib/admin/spending";
import type { Subscription } from "@/lib/admin/subscriptions";
import { paymentLabel, paymentOf, type PayerCard } from "@/lib/admin/subscriptionPayment";
import type { NoteSummary } from "@/lib/admin/notes";
import { readPostRecords, type StoredPost } from "@/lib/server/database";
import { readNoteRecord, readNoteSummaries, type StoredNote } from "@/lib/server/noteDatabase";
import { loadProfile } from "@/lib/server/profile";
import { createListService } from "@/lib/server/listStore";
import { createSpendingAmountService, createSpendingCardService, createSpendingOffsetService } from "@/lib/server/spendingStore";
import { createSubscriptionIncomeService } from "@/lib/server/subscriptionIncomeStore";
import { createSubscriptionPaymentService } from "@/lib/server/subscriptionPaymentStore";
import { createSubscriptionService } from "@/lib/server/subscriptionStore";
import { createSubscriptionTagService } from "@/lib/server/subscriptionTagStore";
import { createTaskChecklistService } from "@/lib/server/taskChecklistStore";
import { createTaskColumnService } from "@/lib/server/taskColumnStore";
import { createTaskLinkService } from "@/lib/server/taskLinkStore";
import { createTaskRepeatService } from "@/lib/server/taskRepeatStore";
import { createTaskSprintService } from "@/lib/server/taskSprintStore";
import { createTaskService } from "@/lib/server/taskStore";
import { createTaskTagService } from "@/lib/server/taskTagStore";

// The board as the assistant reads it to find one task. Read-only: it holds no write call.

export async function readBoard(withChoices: boolean): Promise<BoardData> {
  const links = createTaskLinkService();
  const [tasks, columns, tagData, items, sprintData, repeats, linkRows, choices] = await Promise.all([
    createTaskService().list(),
    createTaskColumnService().list(),
    createTaskTagService().list(),
    createTaskChecklistService().list(),
    createTaskSprintService().list(),
    createTaskRepeatService().list(),
    links.list(),
    withChoices ? links.choices() : Promise.resolve([]),
  ]);
  return {
    tasks,
    columns,
    tags: tagData.tags,
    tagLinks: tagData.links,
    items,
    sprints: sprintData.sprints,
    sprintLinks: sprintData.links,
    repeats,
    links: linkRows,
    choices,
  };
}

const certifications = createListService<CertificationContent>({
  table: "certifications",
  shape: certificationShape,
  check: checkCertification,
  fromData: certificationFromData,
  toData: certificationToData,
});

const experience = createListService<ExperienceContent>({
  table: "experience",
  shape: experienceShape,
  check: checkExperience,
  fromData: experienceFromData,
  toData: experienceToData,
});

const projects = createListService<ProjectContent>({
  table: "projects",
  shape: projectShape,
  check: checkProject,
  fromData: projectFromData,
  toData: projectToData,
});

const techCategories = createListService<TechCategoryContent>({
  table: "tech_categories",
  shape: techShape,
  check: checkTechCategory,
  fromData: techFromData,
  toData: techToData,
});

// One list section's entries as list items, read only.
function entriesOf<C extends SectionContent>(service: { list(): Promise<{ id: string; content: C }[]> }): () => Promise<ListItem[]> {
  return async () => (await service.list()).map((entry) => ({ id: entry.id, content: entry.content }));
}

// How each list section's entries are read, in the section's own order. The type names every section, so a section added
// without an entry here is a type error and never reads another section's table.
const SECTION_READERS: Record<ListSection, () => Promise<ListItem[]>> = {
  experience: entriesOf(experience),
  projects: entriesOf(projects),
  "tech-stack": entriesOf(techCategories),
  certifications: entriesOf(certifications),
  "subscription-tags": async () => (await createSubscriptionTagService().list()).tags.map(({ id, name }) => ({ id, content: { name } })),
  "spending-cards": async () => (await createSpendingCardService().list()).cards.map(({ id, name, currency }) => ({ id, content: { name, currency } })),
  "spending-offsets": async () => {
    const { offsets, cards, income } = await readMoneyData();
    return offsets.map(({ id, note, amount, source, month }) => {
      const card = source === CASH_SOURCE ? null : cards.find((item) => item.id === source);
      return { id, content: { note, amount, source, sourceLabel: card?.name ?? "Cash", currency: card?.currency ?? cashCurrency(income), month } };
    });
  },
  subscriptions: async () => {
    const [subscriptions, { payments, cards }, tagData] = await Promise.all([
      readSubscriptionsForAssistant(),
      createSubscriptionPaymentService().list(),
      createSubscriptionTagService().list(),
    ]);
    return subscriptions.map(({ id, name, price, currency, period, day, month }) => {
      const payer = paymentOf(id, payments);
      const tag = tagOf(id, { tags: tagData.tags, tagLinks: tagData.links });
      const content = { name, price, currency, period, day, month, ...(tag === null ? {} : { tag: { tagId: tag.id, label: tag.name } }) };
      if (payer === null) return { id, content };
      const cardCurrency = cards.find((card) => card.id === payer)?.currency ?? null;
      return { id, content: { ...content, payment: { payer, label: paymentLabel(payer, cards), cardCurrency } } };
    });
  },
};

// One list section's entries in its order, read only.
export function readListEntries(section: ListSection): Promise<ListItem[]> {
  return SECTION_READERS[section]();
}

// The saved profile, read only, to build a proposal's old and new values.
export async function readProfileForAssistant(): Promise<ProfileContent | null> {
  return loadProfile();
}

export async function readPostsForAssistant(): Promise<StoredPost[]> {
  return readPostRecords(false);
}

// The notes' titles and courses, read only. No note text is read here.
export async function readNotesForAssistant(): Promise<NoteSummary[]> {
  const rows = await readNoteSummaries();
  return rows.map((row) => ({ id: row.id, title: row.title, course: row.course, parentId: row.parentId }));
}

// One stored note with its text, read only, for the note the instruction names.
export async function readNoteForAssistant(id: string): Promise<StoredNote | null> {
  return readNoteRecord(id);
}

// The subscriptions in the section's own order, read only, to find the one the instruction names.
export async function readSubscriptionsForAssistant(): Promise<Subscription[]> {
  return createSubscriptionService().list();
}

// The spending cards a typed payment is matched against, read only.
export async function readPayersForAssistant(): Promise<PayerCard[]> {
  return (await createSubscriptionPaymentService().list()).cards;
}

// The subscriptions, the tags and the links between them, read only.
export async function readMoneyData(): Promise<MoneyData> {
  const [subscriptions, { tags, links }, { cards }, { payments }, { offsets }, income] = await Promise.all([
    createSubscriptionService().list(),
    createSubscriptionTagService().list(),
    createSpendingCardService().list(),
    createSubscriptionPaymentService().list(),
    createSpendingOffsetService().list(),
    createSubscriptionIncomeService().read(),
  ]);
  return { subscriptions, tags, tagLinks: links, cards, payments, offsets, income };
}

// One year's recorded card and Cash amounts, read only. A failed read throws, never an empty list.
export async function readSpendingAmounts(year: number): Promise<SpendingAmount[]> {
  const result = await createSpendingAmountService().list(String(year));
  if ("problem" in result) throw new Error("The spending amounts could not be read.");
  return result.amounts;
}
