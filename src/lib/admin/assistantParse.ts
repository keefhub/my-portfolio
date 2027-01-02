import { isObject } from "./wire";

// The model's reply text read once: its parsed value and its kind. Relative imports only, so plain Node can load it.

// The owner's words a field (or one item of a list) came from; a null value in the field then means "not understood".
export type FromEntry = { field: string; words: string; value?: unknown };
export type ModelReply = { kind: string | null; value: unknown; from?: FromEntry[] };

function isFromEntry(entry: unknown): entry is FromEntry {
  return isObject(entry) && typeof entry.field === "string" && typeof entry.words === "string";
}

// Takes `from` off the model's object, so the value is what the shape guards check. A malformed one counts as absent.
function replyOf(value: unknown): ModelReply {
  if (!isObject(value)) return { kind: null, value };
  const { from, ...rest } = value;
  const kind = typeof rest.kind === "string" ? rest.kind : null;
  const entries = Array.isArray(from) ? from.filter(isFromEntry) : [];
  return entries.length === 0 ? { kind, value: rest } : { kind, value: rest, from: entries };
}

// A reply that is not valid JSON has no value; when the text still starts with one of the given kinds it was cut off
// there, and that kind is kept so the module that owns it can answer.
export function parseModelText(text: string, cutOffKinds: readonly string[]): ModelReply {
  const trimmed = text.trim();
  try {
    return replyOf(JSON.parse(trimmed));
  } catch {
    return { kind: cutOffKinds.find((kind) => trimmed.startsWith(`{"kind":"${kind}"`)) ?? null, value: undefined };
  }
}
