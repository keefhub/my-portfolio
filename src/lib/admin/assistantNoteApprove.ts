import { approveAdd, approveEdit, confirmDelete } from "./assistantApproveCore";
import type { AddResult, ApproveStore, DeleteResult, EditResult } from "./assistantApproveCore";
import type { NoteAddProposal, NoteDeletion, NoteEditProposal } from "./assistantNotes";
import { sameNote } from "./assistantNotes";
import type { NoteContent } from "./notes";
import type { TopicProblem } from "./noteTopics";
import type { NotesStore, SearchStore } from "./notesClient";

export type NoteStoreLike = Pick<NotesStore, "get" | "add" | "update" | "remove">;

export type NoteAddResult = AddResult | { ok: false; kind: "parent-gone" };
export type NoteEditResult = EditResult | { ok: false; kind: "parent-gone" };
export type NoteDeleteResult = DeleteResult;

let httpNotes: NoteStoreLike | null = null;
let httpSearch: Pick<SearchStore, "setUp"> | null = null;

async function defaultNotes(): Promise<NoteStoreLike> {
  if (httpNotes === null) httpNotes = (await import("./notesClient")).createHttpNotesStore();
  return httpNotes;
}

async function defaultSearch(): Promise<Pick<SearchStore, "setUp">> {
  if (httpSearch === null) httpSearch = (await import("./notesClient")).createHttpSearchStore();
  return httpSearch;
}

// The refusal the notes route gave for a placement, mapped to the result kind the card shows.
const REFUSAL_KIND: Partial<Record<TopicProblem, "parent-gone" | "changed">> = {
  "parent-not-found": "parent-gone",
  "sub-topics-changed": "changed",
};

type Placing = { parentId?: string | null; subTopics?: number };

export type NoteAddOptions = { mainTopic?: NoteAddProposal["mainTopic"] };

type Adapted = { store: ApproveStore<NoteContent>; refusedAs: (kind: "parent-gone" | "changed") => boolean };

// The client store loads on first use, so the error class is read the same way.
async function refusalOf(error: unknown): Promise<TopicProblem | null> {
  const { NoteTopicError } = await import("./notesClient");
  return error instanceof NoteTopicError ? error.problem : null;
}

// A note is read by its id, so the one record the core looks for is the note of the card.
// The store remembers the refusal its last failed call carried; refusedAs reads it.
function adapt(store: NoteStoreLike | undefined, id: string, placing: Placing): Adapted {
  let refusal: TopicProblem | null = null;
  const used = async (): Promise<NoteStoreLike> => store ?? defaultNotes();
  return {
    store: {
      load: async () => [{ id, content: await (await used()).get(id) }],
      add: async (content) => {
        try {
          return await (await used()).add(content, placing.parentId ?? undefined);
        } catch (error) {
          refusal = await refusalOf(error);
          throw error;
        }
      },
      change: async (entryId, content) => {
        try {
          const notes = await used();
          if (placing.parentId === undefined) return await notes.update(entryId, content);
          return await notes.update(entryId, content, placing.parentId);
        } catch (error) {
          refusal = await refusalOf(error);
          throw error;
        }
      },
      remove: async (entryId) => {
        try {
          return await (await used()).remove(entryId, placing.subTopics);
        } catch (error) {
          refusal = await refusalOf(error);
          throw error;
        }
      },
    },
    refusedAs: (kind) => refusal !== null && REFUSAL_KIND[refusal] === kind,
  };
}

export async function approveNoteAdd(content: NoteContent, store?: NoteStoreLike, options: NoteAddOptions = {}): Promise<NoteAddResult> {
  const adapted = adapt(store, "", { parentId: options.mainTopic?.id });
  const result = await approveAdd(adapted.store, content);
  if (!result.ok && result.kind === "not-saved" && adapted.refusedAs("parent-gone")) return { ok: false, kind: "parent-gone" };
  return result;
}

export async function approveNoteEdit(edit: NoteEditProposal, store?: NoteStoreLike): Promise<NoteEditResult> {
  const adapted = adapt(store, edit.entryId, { parentId: edit.move?.after.id });
  const result = await approveEdit(adapted.store, edit.entryId, edit.before, edit.after, sameNote);
  if (!result.ok && result.kind === "not-saved" && adapted.refusedAs("parent-gone")) return { ok: false, kind: "parent-gone" };
  return result;
}

export async function confirmNoteDelete(deletion: NoteDeletion, store?: NoteStoreLike): Promise<NoteDeleteResult> {
  const adapted = adapt(store, deletion.entryId, { subTopics: deletion.subTopics });
  const result = await confirmDelete(adapted.store, deletion.entryId, deletion.before, sameNote);
  if (!result.ok && result.kind === "not-deleted" && adapted.refusedAs("changed")) return { ok: false, kind: "changed" };
  return result;
}

export async function setUpNoteSearching(id: string, search?: Pick<SearchStore, "setUp">): Promise<"searchable" | "not-yet"> {
  try {
    const outcome = await (search ?? (await defaultSearch())).setUp(id);
    return outcome.searchable ? "searchable" : "not-yet";
  } catch {
    return "not-yet";
  }
}
