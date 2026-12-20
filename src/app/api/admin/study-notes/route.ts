import { getPanelState } from "@/lib/auth";
import { createNoteService } from "@/lib/server/noteStore";

export const dynamic = "force-dynamic";

const HEADERS = { "Cache-Control": "no-store" };

const service = createNoteService();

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

function idOf(request: Request): string | undefined {
  return new URL(request.url).searchParams.get("id") ?? undefined;
}

export async function GET(request: Request): Promise<Response> {
  const refused = await refusal();
  if (refused) return refused;
  try {
    const params = new URL(request.url).searchParams;
    if (!params.has("id")) return reply({ notes: await service.list() }, 200);
    const result = await service.get(params.get("id"));
    if (result === "invalid") return reply({ error: "invalid" }, 400);
    if (result === "not-found") return reply({ error: "not-found" }, 404);
    return reply({ note: result }, 200);
  } catch {
    return reply({ error: "unavailable" }, 503);
  }
}

export async function POST(request: Request): Promise<Response> {
  const refused = await refusal();
  if (refused) return refused;
  try {
    const result = await service.add(await readBody(request));
    if (result.ok) return reply({ id: result.id }, 200);
    if (result.problem !== undefined) return reply({ error: result.problem }, 409);
    return reply({ error: "invalid" }, 400);
  } catch {
    return reply({ error: "unavailable" }, 503);
  }
}

export async function PUT(request: Request): Promise<Response> {
  const refused = await refusal();
  if (refused) return refused;
  try {
    const result = await service.update(idOf(request), await readBody(request));
    if (result.kind === "refused") return reply({ error: result.problem }, 409);
    if (result.kind === "updated") return reply({ updated: true }, 200);
    if (result.kind === "not-found") return reply({ error: "not-found" }, 404);
    return reply({ error: "invalid" }, 400);
  } catch {
    return reply({ error: "unavailable" }, 503);
  }
}

export async function DELETE(request: Request): Promise<Response> {
  const refused = await refusal();
  if (refused) return refused;
  try {
    const result = await service.remove(idOf(request), new URL(request.url).searchParams.get("subTopics") ?? undefined);
    if (result.kind === "refused") return reply({ error: result.problem }, 409);
    if (result.kind === "deleted") return reply({ deleted: true }, 200);
    if (result.kind === "not-found") return reply({ error: "not-found" }, 404);
    return reply({ error: "invalid" }, 400);
  } catch {
    return reply({ error: "unavailable" }, 503);
  }
}
