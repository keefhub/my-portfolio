import { getPanelState } from "@/lib/auth";
import { createAskService } from "@/lib/server/askStore";

export const dynamic = "force-dynamic";

const HEADERS = { "Cache-Control": "no-store" };

const service = createAskService();

function reply(body: unknown, status: number): Response {
  return Response.json(body, { status, headers: HEADERS });
}

async function refusal(): Promise<Response | null> {
  const state = await getPanelState();
  if (state === "signed-out") return reply({ error: "not-signed-in" }, 401);
  if (state === "not-allowed") return reply({ error: "not-allowed" }, 403);
  return null;
}

export async function POST(request: Request): Promise<Response> {
  const refused = await refusal();
  if (refused) return refused;
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return reply({ error: "invalid" }, 400);
  }
  try {
    const outcome = await service.ask(body);
    if (outcome === "invalid") return reply({ error: "invalid" }, 400);
    if (outcome.kind === "answered") return reply({ status: "answered", answer: outcome.answer, sources: outcome.sources }, 200);
    if (outcome.kind === "not-covered") return reply({ status: "not-covered" }, 200);
    if (outcome.kind === "course-empty") return reply({ status: "course-empty" }, 200);
    return reply({ error: "unavailable" }, 503);
  } catch {
    return reply({ error: "unavailable" }, 503);
  }
}
