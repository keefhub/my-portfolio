import { getPanelState } from "@/lib/auth";
import { createTaskTagService } from "@/lib/server/taskTagStore";

export const dynamic = "force-dynamic";

const HEADERS = { "Cache-Control": "no-store" };

const service = createTaskTagService();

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

function failure(problem: string): Response {
  if (problem === "duplicate") return reply({ error: "duplicate" }, 409);
  if (problem === "not-found" || problem === "tag-not-found") return reply({ error: problem }, 404);
  return reply({ error: problem }, 400);
}

function written(result: { tag: unknown } | { problem: string }): Response {
  return "tag" in result ? reply({ tag: result.tag }, 200) : failure(result.problem);
}

export async function GET(): Promise<Response> {
  const refused = await refusal();
  if (refused) return refused;
  try {
    return reply(await service.list(), 200);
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
    return written(await service.change(paramOf(request, "id"), await readBody(request)));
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
    if (result === "not-found") return reply({ error: "not-found" }, 404);
    return reply({ error: "invalid" }, 400);
  } catch {
    return reply({ error: "unavailable" }, 503);
  }
}

export async function PATCH(request: Request): Promise<Response> {
  const refused = await refusal();
  if (refused) return refused;
  const taskId = paramOf(request, "taskId");
  if (taskId === undefined) return reply({ error: "invalid" }, 400);
  try {
    const result = await service.setForTask(taskId, await readBody(request));
    return "tagIds" in result ? reply({ tagIds: result.tagIds }, 200) : failure(result.problem);
  } catch {
    return reply({ error: "unavailable" }, 503);
  }
}
