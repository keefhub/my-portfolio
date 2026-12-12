import { isObject } from "./wire";

// The model's reply text read once: its parsed value and its kind. Relative imports only, so plain Node can load it.

export type ModelReply = { kind: string | null; value: unknown };

// A reply that is not valid JSON has no value; when the text still starts with one of the given kinds it was cut off
// there, and that kind is kept so the module that owns it can answer.
export function parseModelText(text: string, cutOffKinds: readonly string[]): ModelReply {
  const trimmed = text.trim();
  try {
    const value: unknown = JSON.parse(trimmed);
    return { kind: isObject(value) && typeof value.kind === "string" ? value.kind : null, value };
  } catch {
    return { kind: cutOffKinds.find((kind) => trimmed.startsWith(`{"kind":"${kind}"`)) ?? null, value: undefined };
  }
}
