import { approveAdd, approveEdit, confirmDelete } from "./assistantApproveCore";
import type { AddResult, ApproveStore, DeleteResult, EditResult } from "./assistantApproveCore";
import type { NoteDeletion, NoteEditProposal } from "./assistantNotes";
import { sameNote } from "./assistantNotes";
import type { NoteContent } from "./notes";
import type { NotesStore, SearchStore } from "./notesClient";

export type NoteStoreLike = Pick<NotesStore, "get" | "add" | "update" | "remove">;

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

// A note is read by its id, so the one record the core looks for is the note of the card.
function adapt(store: NoteStoreLike | undefined, id: string): ApproveStore<NoteContent> {
  const used = async (): Promise<NoteStoreLike> => store ?? defaultNotes();
  return {
    load: async () => [{ id, content: await (await used()).get(id) }],
    add: async (content) => (await used()).add(content),
    change: async (entryId, content) => (await used()).update(entryId, content),
    remove: async (entryId) => (await used()).remove(entryId),
  };
}

export function approveNoteAdd(content: NoteContent, store?: NoteStoreLike): Promise<AddResult> {
  return approveAdd(adapt(store, ""), content);
}

export function approveNoteEdit(edit: NoteEditProposal, store?: NoteStoreLike): Promise<EditResult> {
  return approveEdit(adapt(store, edit.entryId), edit.entryId, edit.before, edit.after, sameNote);
}

export function confirmNoteDelete(deletion: NoteDeletion, store?: NoteStoreLike): Promise<DeleteResult> {
  return confirmDelete(adapt(store, deletion.entryId), deletion.entryId, deletion.before, sameNote);
}

export async function setUpNoteSearching(id: string, search?: Pick<SearchStore, "setUp">): Promise<"searchable" | "not-yet"> {
  try {
    const outcome = await (search ?? (await defaultSearch())).setUp(id);
    return outcome.searchable ? "searchable" : "not-yet";
  } catch {
    return "not-yet";
  }
}
