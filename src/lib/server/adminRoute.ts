import "server-only";
import type { PanelState } from "@/lib/admin/access";

// The parts every owner-only route handler of src/app/api/admin repeats. The owner decision itself is handed in by the
// route (it passes in the sign-in module's `getPanelState`; only src/app/api and the panel may import that module).

const HEADERS = { "Cache-Control": "no-store" };

export function reply(body: unknown, status: number): Response {
  return Response.json(body, { status, headers: HEADERS });
}

// The reply for a visitor who is not the owner, or null for the owner. A route calls it first, before it reads the
// body or the query or touches any service.
export function ownerRefusal(getState: () => Promise<PanelState>): () => Promise<Response | null> {
  return async () => {
    const state = await getState();
    if (state === "signed-out") return reply({ error: "not-signed-in" }, 401);
    if (state === "not-allowed") return reply({ error: "not-allowed" }, 403);
    return null;
  };
}

export async function readJsonBody(request: Request): Promise<{ ok: true; body: unknown } | { ok: false }> {
  try {
    return { ok: true, body: await request.json() };
  } catch {
    return { ok: false };
  }
}

// The JSON body, or undefined when it cannot be read.
export async function readBody(request: Request): Promise<unknown> {
  const read = await readJsonBody(request);
  return read.ok ? read.body : undefined;
}

// A query value; a missing or empty one is undefined.
export function paramOf(request: Request, name: string): string | undefined {
  const value = new URL(request.url).searchParams.get(name);
  return value === null || value === "" ? undefined : value;
}

// Runs the handler's work; anything it throws is the 503 "unavailable" reply.
export async function guarded(work: () => Promise<Response>): Promise<Response> {
  try {
    return await work();
  } catch {
    return reply({ error: "unavailable" }, 503);
  }
}

// A problem code as `{ error: problem }` with the status the route gives it (400 for any other code unless said).
export function problemReply(problem: string, statuses: Readonly<Record<string, number>>, fallback = 400): Response {
  return reply({ error: problem }, statuses[problem] ?? fallback);
}

// The answer of a delete: `{ deleted: true }` or the problem.
export function deleteReply(result: string, statuses: Readonly<Record<string, number>>): Response {
  return result === "deleted" ? reply({ deleted: true }, 200) : problemReply(result, statuses);
}
