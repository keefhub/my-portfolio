import { getPanelState } from "@/lib/auth";
import { createChatService } from "@/lib/server/chatStore";

export const dynamic = "force-dynamic";

const HEADERS = { "Cache-Control": "no-store" };

const service = createChatService();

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
    if (!params.has("id")) return reply({ chats: await service.list() }, 200);
    const result = await service.get(params.get("id"));
    if (result === "invalid") return reply({ error: "invalid" }, 400);
    if (result === "not-found") return reply({ error: "not-found" }, 404);
    return reply({ chat: result }, 200);
  } catch {
    return reply({ error: "unavailable" }, 503);
  }
}

export async function POST(request: Request): Promise<Response> {
  const refused = await refusal();
  if (refused) return refused;
  try {
    const result = await service.save(await readBody(request));
    if (result === "invalid") return reply({ error: "invalid" }, 400);
    if (result === "not-found") return reply({ error: "not-found" }, 404);
    return reply({ id: result.id }, 200);
  } catch {
    return reply({ error: "unavailable" }, 503);
  }
}

export async function DELETE(request: Request): Promise<Response> {
  const refused = await refusal();
  if (refused) return refused;
  try {
    const result = await service.remove(idOf(request));
    if (result === "deleted") return reply({ deleted: true }, 200);
    if (result === "not-found") return reply({ error: "not-found" }, 404);
    return reply({ error: "invalid" }, 400);
  } catch {
    return reply({ error: "unavailable" }, 503);
  }
}
