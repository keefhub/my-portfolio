import { getPanelState } from "@/lib/auth";
import { createTaskColumnService } from "@/lib/server/taskColumnStore";

export const dynamic = "force-dynamic";

const HEADERS = { "Cache-Control": "no-store" };

const service = createTaskColumnService();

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
  const id = new URL(request.url).searchParams.get("id");
  return id === null || id === "" ? undefined : id;
}

function written(result: { column: unknown } | { problem: string }): Response {
  if ("column" in result) return reply({ column: result.column }, 200);
  if (result.problem === "duplicate") return reply({ error: "duplicate" }, 409);
  if (result.problem === "not-found") return reply({ error: "not-found" }, 404);
  return reply({ error: result.problem }, 400);
}

export async function GET(): Promise<Response> {
  const refused = await refusal();
  if (refused) return refused;
  try {
    return reply({ columns: await service.list() }, 200);
  } catch {
    return reply({ error: "unavailable" }, 503);
  }
}

export async function POST(request: Request): Promise<Response> {
  const refused = await refusal();
  if (refused) return refused;
  try {
    return written(await service.add(await readBody(request)));
  } catch {
    return reply({ error: "unavailable" }, 503);
  }
}

export async function PUT(request: Request): Promise<Response> {
  const refused = await refusal();
  if (refused) return refused;
  try {
    return written(await service.rename(idOf(request), await readBody(request)));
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
    if (result === "has-tasks") return reply({ error: "has-tasks" }, 409);
    return reply({ error: "invalid" }, 400);
  } catch {
    return reply({ error: "unavailable" }, 503);
  }
}
