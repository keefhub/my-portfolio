import { approveAdd, approveEdit, confirmDelete } from "./assistantApproveCore";
import type { AddResult, ApproveStore, DeleteResult, EditResult } from "./assistantApproveCore";
import type { NoteAddProposal, NoteDeletion, NoteEditProposal } from "./assistantNotes";
import { sameNote } from "./assistantNotes";
import type { NoteContent } from "./notes";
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

// The refusal the notes route gave for a placement, read by its problem code (the client store loads on first use).
type Seen = { problem: string | null };

function problemOf(error: unknown): string | null {
  if (typeof error === "object" && error !== null && "problem" in error) {
    const problem = (error as { problem: unknown }).problem;
    return typeof problem === "string" ? problem : null;
  }
  return null;
}

type Placing = { parentId?: string | null; subTopics?: number };

// A note is read by its id, so the one record the core looks for is the note of the card.
function adapt(store: NoteStoreLike | undefined, id: string, placing: Placing, seen: Seen): ApproveStore<NoteContent> {
  const used = async (): Promise<NoteStoreLike> => store ?? defaultNotes();
  const watch = async <T,>(run: () => Promise<T>): Promise<T> => {
    try {
      return await run();
    } catch (error) {
      seen.problem = problemOf(error);
      throw error;
    }
  };
  return {
    load: async () => [{ id, content: await (await used()).get(id) }],
    add: async (content) => watch(async () => (await used()).add(content, placing.parentId ?? undefined)),
    change: async (entryId, content) =>
      watch(async () => {
        const notes = await used();
        if (placing.parentId === undefined) return notes.update(entryId, content);
        return notes.update(entryId, content, placing.parentId);
      }),
    remove: async (entryId) => watch(async () => (await used()).remove(entryId, placing.subTopics)),
  };
}

export async function approveNoteAdd(
  content: NoteContent,
  store?: NoteStoreLike,
  mainTopic?: NoteAddProposal["mainTopic"],
): Promise<NoteAddResult> {
  const seen: Seen = { problem: null };
  const result = await approveAdd(adapt(store, "", { parentId: mainTopic?.id }, seen), content);
  if (!result.ok && result.kind === "not-saved" && seen.problem === "parent-not-found") return { ok: false, kind: "parent-gone" };
  return result;
}

export async function approveNoteEdit(edit: NoteEditProposal, store?: NoteStoreLike): Promise<NoteEditResult> {
  const seen: Seen = { problem: null };
  const result = await approveEdit(
    adapt(store, edit.entryId, { parentId: edit.move?.after.id }, seen),
    edit.entryId,
    edit.before,
    edit.after,
    sameNote,
  );
  if (!result.ok && result.kind === "not-saved" && seen.problem === "parent-not-found") return { ok: false, kind: "parent-gone" };
  return result;
}

export async function confirmNoteDelete(deletion: NoteDeletion, store?: NoteStoreLike): Promise<NoteDeleteResult> {
  const seen: Seen = { problem: null };
  const result = await confirmDelete(adapt(store, deletion.entryId, { subTopics: deletion.subTopics }, seen), deletion.entryId, deletion.before, sameNote);
  if (!result.ok && result.kind === "not-deleted" && seen.problem === "sub-topics-changed") return { ok: false, kind: "changed" };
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
