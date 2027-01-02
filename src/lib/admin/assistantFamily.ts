import type { MoneyData } from "./assistantMoneyData";
import type { BoardData } from "./assistantTaskState";
import type { ListItem, ListSection } from "./assistantListSections";
import type { NoteRecord } from "./assistantNotes";
import type { FromEntry, ModelReply } from "./assistantParse";
import type { PostRecord } from "./assistantPosts";
import type { PickState } from "./assistantQuestion";
import type { FactRecord } from "./assistantWorkedOut";
import type { NoteSummary } from "./notes";
import type { ProfileContent } from "./profile";
import type { SpendingAmount } from "./spending";
import type { PayerCard } from "./subscriptionPayment";

// What every reader of a model reply is handed, and what a family of readers registers. Types only, so it costs nothing at
// run time and plain Node can load the readers that name it.

// The record loaders a reader may call, each read-only. A reader calls one only under the conditions its own kinds need.
export type RecordLoaders = {
  readListEntries(section: ListSection): Promise<readonly ListItem[]>;
  readProfileForAssistant(): Promise<ProfileContent | null>;
  readPostsForAssistant(): Promise<readonly PostRecord[]>;
  readNotesForAssistant(): Promise<readonly NoteSummary[]>;
  readNoteForAssistant(id: string): Promise<NoteRecord | null>;
  readBoard(withChoices: boolean): Promise<BoardData>;
  readPayersForAssistant(): Promise<readonly PayerCard[]>;
  readMoneyData(): Promise<MoneyData>;
  readSpendingAmounts(year: number): Promise<SpendingAmount[]>;
};

// earlierFrom: the words the open chat's earlier model replies quoted for their values.
export type ReaderContext = RecordLoaders &
  PickState & { instruction: string; today: string; tagNames: readonly string[]; earlierFrom?: readonly FromEntry[] };

// One family of model kinds and the one reader that answers all of them. facts declares, for each kind the family claims,
// how each key of its reply is read. cutOffKinds are the kinds a reply cut off after its first words is still read as;
// each is one of the claimed kinds.
export type ReplyFamily<Result> = {
  cutOffKinds: readonly string[];
  facts: Readonly<Record<string, FactRecord>>;
  read(reply: ModelReply, ctx: ReaderContext): Promise<Result>;
};
