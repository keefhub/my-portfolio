import { getPanelState } from "@/lib/auth";
import { createTaskMoveService } from "@/lib/server/taskMoveStore";

export const dynamic = "force-dynamic";

const HEADERS = { "Cache-Control": "no-store" };

const service = createTaskMoveService();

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

export async function POST(request: Request): Promise<Response> {
  const refused = await refusal();
  if (refused) return refused;
  try {
    const result = await service.move(await readBody(request));
    if ("tasks" in result) return reply({ tasks: result.tasks }, 200);
    if (result.problem === "invalid") return reply({ error: "invalid" }, 400);
    return reply({ error: result.problem }, 404);
  } catch {
    return reply({ error: "unavailable" }, 503);
  }
}
