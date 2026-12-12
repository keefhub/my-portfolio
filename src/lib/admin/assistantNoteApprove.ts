import type { NoteDeletion, NoteEditProposal } from "./assistantNotes";
import { sameNote } from "./assistantNotes";
import type { NoteContent } from "./notes";
import type { NotesStore, SearchStore } from "./notesClient";

export type NoteStoreLike = Pick<NotesStore, "get" | "add" | "update" | "remove">;
export type NoteAddResult = { ok: true; id: string } | { ok: false; kind: "not-saved" };
export type NoteEditResult = { ok: true } | { ok: false; kind: "not-saved" | "changed" | "gone" };
export type NoteDeleteResult = { ok: true } | { ok: false; kind: "not-deleted" | "changed" | "gone" };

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

function isGone(error: unknown): boolean {
  return error instanceof Error && error.name === "NoteGoneError";
}

export async function approveNoteAdd(content: NoteContent, store?: NoteStoreLike): Promise<NoteAddResult> {
  try {
    const id = await (store ?? (await defaultNotes())).add(content);
    return { ok: true, id };
  } catch {
    return { ok: false, kind: "not-saved" };
  }
}

export async function approveNoteEdit(edit: NoteEditProposal, store?: NoteStoreLike): Promise<NoteEditResult> {
  let used: NoteStoreLike;
  try {
    used = store ?? (await defaultNotes());
    const fresh = await used.get(edit.entryId);
    if (!sameNote(fresh, edit.before)) return { ok: false, kind: "changed" };
  } catch (error) {
    return { ok: false, kind: isGone(error) ? "gone" : "not-saved" };
  }
  try {
    await used.update(edit.entryId, edit.after);
    return { ok: true };
  } catch {
    return { ok: false, kind: "not-saved" };
  }
}

export async function confirmNoteDelete(deletion: NoteDeletion, store?: NoteStoreLike): Promise<NoteDeleteResult> {
  let used: NoteStoreLike;
  try {
    used = store ?? (await defaultNotes());
    const fresh = await used.get(deletion.entryId);
    if (!sameNote(fresh, deletion.before)) return { ok: false, kind: "changed" };
  } catch (error) {
    return { ok: false, kind: isGone(error) ? "gone" : "not-deleted" };
  }
  try {
    await used.remove(deletion.entryId);
    return { ok: true };
  } catch {
    return { ok: false, kind: "not-deleted" };
  }
}

export async function setUpNoteSearching(id: string, search?: Pick<SearchStore, "setUp">): Promise<"searchable" | "not-yet"> {
  try {
    const outcome = await (search ?? (await defaultSearch())).setUp(id);
    return outcome.searchable ? "searchable" : "not-yet";
  } catch {
    return "not-yet";
  }
}
