// Client-safe types of the searching answers (the messages are added by a later step).

export type NoteSearchState = { id: string; searchable: boolean };
export type SearchCause = "not-set-up" | "unreachable";
export type SetUpOutcome = { searchable: true } | { searchable: false; cause: SearchCause | "changed" };
export type RebuildOutcome = {
  rebuilt: number;
  failed: number;
  complete: boolean;
  cause?: SearchCause;
  states: NoteSearchState[];
};
