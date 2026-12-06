import { getPanelState } from "@/lib/auth";
import { createSummaryService } from "@/lib/server/summaryStore";

export const dynamic = "force-dynamic";

const HEADERS = { "Cache-Control": "no-store" };

const service = createSummaryService();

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
    const outcome = await service.summarise(body);
    if (outcome === "invalid") return reply({ error: "invalid" }, 400);
    if (outcome.kind === "summarised") return reply({ status: "summarised", summary: outcome.text, sources: outcome.sources }, 200);
    if (outcome.kind === "not-covered") return reply({ status: "not-covered" }, 200);
    if (outcome.kind === "not-set-up") return reply({ error: "not-set-up" }, 503);
    return reply({ error: "unavailable" }, 503);
  } catch {
    return reply({ error: "unavailable" }, 503);
  }
}
