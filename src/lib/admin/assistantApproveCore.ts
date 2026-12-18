// The one approve path of the Overview assistant: a fresh read, a compare with what the card showed, one write.
// Relative imports only and no runtime import of a client store: the specs load the section modules in plain Node.

import { storeErrorCode } from "./storeErrors";

export type AddResult = { ok: true; id: string } | { ok: false; kind: "not-saved" | "taken" | "partial" };
export type EditResult = { ok: true } | { ok: false; kind: "not-saved" | "partial" | "changed" | "gone" };
export type DeleteResult = { ok: true } | { ok: false; kind: "not-deleted" | "changed" | "gone" };

// What a section hands the core: its stored records as { id, content } and the three writes.
// Stored is what a read returns; Written is what a save takes (they differ for a subscription).
export type ApproveStore<Stored, Written = Stored> = {
  load(): Promise<Array<{ id: string; content: Stored }>>;
  add(content: Written): Promise<string>;
  change(id: string, content: Written): Promise<void>;
  remove(id: string): Promise<void>;
};

// The stores signal "the record is gone" (a 404 reply) or "it collides with a stored one" (409) by the code of the error
// they throw (storeErrors.ts); a record missing from the read is gone too. The codes are read, not the classes, because
// the client stores load only on first use.
export function isGone(error: unknown): boolean {
  return storeErrorCode(error) === "gone";
}

// Runs a store call and turns the named "record is gone" errors of a client store into the code the approve core reads.
export async function goneOn<T>(names: readonly string[], run: () => Promise<T>): Promise<T> {
  try {
    return await run();
  } catch (error) {
    if (error instanceof Error && names.includes(error.name)) throw Object.assign(new Error("The record is gone."), { code: "gone" });
    throw error;
  }
}

export function isConflict(error: unknown): boolean {
  return storeErrorCode(error) === "conflict";
}

// `taken` names the error that means the new record collides with a stored one (a post address).
export async function approveAdd<Stored, Written>(
  store: ApproveStore<Stored, Written>,
  content: Written,
  taken?: (error: unknown) => boolean,
): Promise<AddResult> {
  try {
    return { ok: true, id: await store.add(content) };
  } catch (error) {
    return { ok: false, kind: taken !== undefined && taken(error) ? "taken" : "not-saved" };
  }
}

async function findCurrent<Stored, Written, Before>(
  store: ApproveStore<Stored, Written>,
  id: string,
  before: Before,
  same: (stored: Stored, before: Before) => boolean,
): Promise<"gone" | "changed" | null> {
  const stored = (await store.load()).find((item) => item.id === id);
  if (stored === undefined) return "gone";
  return same(stored.content, before) ? null : "changed";
}

export async function approveEdit<Stored, Written, Before>(
  store: ApproveStore<Stored, Written>,
  id: string,
  before: Before,
  after: Written,
  same: (stored: Stored, before: Before) => boolean,
): Promise<EditResult> {
  try {
    const problem = await findCurrent(store, id, before, same);
    if (problem !== null) return { ok: false, kind: problem };
    await store.change(id, after);
    return { ok: true };
  } catch (error) {
    return { ok: false, kind: isGone(error) ? "gone" : "not-saved" };
  }
}

export async function confirmDelete<Stored, Written, Before>(
  store: ApproveStore<Stored, Written>,
  id: string,
  before: Before,
  same: (stored: Stored, before: Before) => boolean,
): Promise<DeleteResult> {
  try {
    const problem = await findCurrent(store, id, before, same);
    if (problem !== null) return { ok: false, kind: problem };
    await store.remove(id);
    return { ok: true };
  } catch (error) {
    return { ok: false, kind: isGone(error) ? "gone" : "not-deleted" };
  }
}
