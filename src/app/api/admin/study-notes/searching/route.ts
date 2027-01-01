import { getPanelState } from "@/lib/auth";
import { createNoteSearchService } from "@/lib/server/noteSearchStore";

export const dynamic = "force-dynamic";

const HEADERS = { "Cache-Control": "no-store" };

const service = createNoteSearchService();

function reply(body: unknown, status: number): Response {
  return Response.json(body, { status, headers: HEADERS });
}

async function refusal(): Promise<Response | null> {
  const state = await getPanelState();
  if (state === "signed-out") return reply({ error: "not-signed-in" }, 401);
  if (state === "not-allowed") return reply({ error: "not-allowed" }, 403);
  return null;
}

export async function GET(): Promise<Response> {
  const refused = await refusal();
  if (refused) return refused;
  try {
    return reply({ states: await service.states() }, 200);
  } catch {
    return reply({ error: "unavailable" }, 503);
  }
}

export async function POST(request: Request): Promise<Response> {
  const refused = await refusal();
  if (refused) return refused;
  try {
    const params = new URL(request.url).searchParams;
    if (!params.has("id")) return reply(await service.rebuild(), 200);
    const result = await service.setUp(params.get("id"));
    if (result === "invalid") return reply({ error: "invalid" }, 400);
    if (result === "not-found") return reply({ error: "not-found" }, 404);
    return reply(result, 200);
  } catch {
    return reply({ error: "unavailable" }, 503);
  }
}
