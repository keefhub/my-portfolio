import { getPanelState } from "@/lib/auth";
import { createNoteHistoryService } from "@/lib/server/historyStore";

export const dynamic = "force-dynamic";

const HEADERS = { "Cache-Control": "no-store" };

const service = createNoteHistoryService();

function reply(body: unknown, status: number): Response {
  return Response.json(body, { status, headers: HEADERS });
}

async function refusal(): Promise<Response | null> {
  const state = await getPanelState();
  if (state === "signed-out") return reply({ error: "not-signed-in" }, 401);
  if (state === "not-allowed") return reply({ error: "not-allowed" }, 403);
  return null;
}

async function readBody(request: Request): Promise<unknown> {
  try {
    return await request.json();
  } catch {
    return undefined;
  }
}

export async function GET(request: Request): Promise<Response> {
  const refused = await refusal();
  if (refused) return refused;
  try {
    const result = await service.list(new URL(request.url).searchParams.get("id"));
    if (result === "invalid") return reply({ error: "invalid" }, 400);
    return reply(result, 200);
  } catch {
    return reply({ error: "unavailable" }, 503);
  }
}

export async function POST(request: Request): Promise<Response> {
  const refused = await refusal();
  if (refused) return refused;
  try {
    const body = await readBody(request);
    const fields =
      typeof body === "object" && body !== null && !Array.isArray(body) ? (body as Record<string, unknown>) : {};
    const result = await service.restore(fields.id, fields.versionId);
    if (result === "restored") return reply({ restored: true }, 200);
    if (result === "not-found") return reply({ error: "not-found" }, 404);
    return reply({ error: "invalid" }, 400);
  } catch {
    return reply({ error: "unavailable" }, 503);
  }
}
