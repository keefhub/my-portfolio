// Client-safe types and messages of the searching answers.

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

export const SEARCH_MESSAGES = {
  searchable: "Searchable",
  notYet: "Not yet searchable",
  settingUp: "Setting up searching",
  rebuildButton: "Rebuild searching",
  rebuilding: "Rebuilding searching…",
  notSetUp: "Searching is not set up yet. Your note is saved.",
  unreachable: "The search service could not be reached. Your note is saved.",
  rebuildFailedLead: "Some notes could not be made searchable.",
  causeNotSetUp: "Searching is not set up yet.",
  causeUnreachable: "The search service could not be reached.",
} as const;

export function savedFailureMessage(cause: SearchCause): string {
  return cause === "not-set-up" ? SEARCH_MESSAGES.notSetUp : SEARCH_MESSAGES.unreachable;
}

export function rebuildDoneMessage(rebuilt: number): string {
  return rebuilt === 1 ? "Searching was rebuilt for 1 note." : `Searching was rebuilt for ${rebuilt} notes.`;
}

export function rebuildFailedMessage(cause: SearchCause | undefined): string {
  const tail = cause === "not-set-up" ? SEARCH_MESSAGES.causeNotSetUp : SEARCH_MESSAGES.causeUnreachable;
  return `${SEARCH_MESSAGES.rebuildFailedLead} ${tail}`;
}

export function summaryText(searchable: number, total: number): string {
  return `${searchable} of ${total} notes searchable`;
}
