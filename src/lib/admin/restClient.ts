// Client-safe plumbing shared by the browser stores of the owner-only task and reminder routes.

import { hasOnlyKeys, isObject, requestFailure } from "@/lib/admin/wire";

const TIMEOUT_MS = 10000;

export type Reply = { status: number; body: unknown };

// One request: no cache, a 10 second limit, a JSON body only when one is given.
// A network failure or a reply that is not JSON is the one request failure.
export async function request(url: string, method: string, body?: unknown): Promise<Reply> {
  const init: RequestInit = { method, cache: "no-store", signal: AbortSignal.timeout(TIMEOUT_MS) };
  if (body !== undefined) {
    init.headers = { "content-type": "application/json" };
    init.body = JSON.stringify(body);
  }
  let response: Response;
  try {
    response = await fetch(url, init);
  } catch {
    throw requestFailure();
  }
  try {
    return { status: response.status, body: (await response.clone().json()) as unknown };
  } catch {
    throw requestFailure();
  }
}

// A reply that holds exactly one key, read by the given reader.
export function readEnvelope<T>(body: unknown, key: string, reader: (value: unknown) => T): T {
  if (!isObject(body) || !hasOnlyKeys(body, [key])) throw requestFailure();
  return reader(body[key]);
}

export function readList<T>(value: unknown, reader: (item: unknown) => T): T[] {
  if (!Array.isArray(value)) throw requestFailure();
  return (value as unknown[]).map((item) => reader(item));
}

// The reply of a delete: 200 `{deleted: true}`, or 404 `{error: "not-found"}` (the entry was already gone).
export function readDeleteReply(status: number, body: unknown): void {
  if (status !== 200 && status !== 404) throw requestFailure();
  if (!isObject(body) || !hasOnlyKeys(body, [status === 200 ? "deleted" : "error"])) throw requestFailure();
  if (status === 200 ? body.deleted !== true : body.error !== "not-found") throw requestFailure();
}

export class Rejected<P extends string> extends Error {
  readonly problem: P;
  constructor(problem: P, name: string = "Rejected") {
    super(problem);
    this.name = name;
    this.problem = problem;
  }
}

// For each status, the error codes the route may refuse with.
export type RejectionTable<P extends string> = Readonly<Record<number, readonly P[]>>;

export function readRejection<P extends string>(reply: Reply, table: RejectionTable<P>): P | null {
  const allowed = table[reply.status];
  if (allowed === undefined) return null;
  const { body } = reply;
  if (!isObject(body) || !hasOnlyKeys(body, ["error"])) return null;
  const error = body.error;
  if (typeof error === "string" && (allowed as readonly string[]).includes(error)) return error as P;
  return null;
}

export function rejectIfRefused<P extends string>(
  reply: Reply,
  table: RejectionTable<P>,
  make: (problem: P) => Error,
): void {
  const problem = readRejection(reply, table);
  if (problem !== null) throw make(problem);
}
