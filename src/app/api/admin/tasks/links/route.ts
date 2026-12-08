import { getPanelState } from "@/lib/auth";
import { createTaskLinkService } from "@/lib/server/taskLinkStore";

export const dynamic = "force-dynamic";

const HEADERS = { "Cache-Control": "no-store" };

const service = createTaskLinkService();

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

function paramOf(request: Request, name: string): string | undefined {
  const value = new URL(request.url).searchParams.get(name);
  return value === null || value === "" ? undefined : value;
}

export async function GET(request: Request): Promise<Response> {
  const refused = await refusal();
  if (refused) return refused;
  const choices = new URL(request.url).searchParams.get("choices");
  if (choices !== null && choices !== "1") return reply({ error: "invalid" }, 400);
  try {
    if (choices === "1") return reply({ choices: await service.choices() }, 200);
    return reply({ links: await service.list() }, 200);
  } catch {
    return reply({ error: "unavailable" }, 503);
  }
}

export async function POST(request: Request): Promise<Response> {
  const refused = await refusal();
  if (refused) return refused;
  try {
    const result = await service.add(await readBody(request));
    if ("link" in result) return reply({ link: result.link }, 200);
    const status =
      result.problem === "duplicate" || result.problem === "too-many"
        ? 409
        : result.problem === "task-not-found" || result.problem === "target-not-found"
          ? 404
          : 400;
    return reply({ error: result.problem }, status);
  } catch {
    return reply({ error: "unavailable" }, 503);
  }
}

export async function DELETE(request: Request): Promise<Response> {
  const refused = await refusal();
  if (refused) return refused;
  try {
    const result = await service.remove(paramOf(request, "id"));
    if (result === "deleted") return reply({ deleted: true }, 200);
    return reply({ error: result }, result === "not-found" ? 404 : 400);
  } catch {
    return reply({ error: "unavailable" }, 503);
  }
}
