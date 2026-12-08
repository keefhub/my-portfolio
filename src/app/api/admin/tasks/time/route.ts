import { getPanelState } from "@/lib/auth";
import { createTaskTimeService } from "@/lib/server/taskTimeStore";

export const dynamic = "force-dynamic";

const HEADERS = { "Cache-Control": "no-store" };

const service = createTaskTimeService();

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
  if (problem === "too-many" || problem === "timer-running") return reply({ error: problem }, 409);
  if (problem === "not-found") return reply({ error: "not-found" }, 404);
  return reply({ error: problem }, 400);
}

export async function GET(): Promise<Response> {
  const refused = await refusal();
  if (refused) return refused;
  try {
    const { entries, timers, now } = await service.list();
    return reply({ entries, timers, now }, 200);
  } catch {
    return reply({ error: "unavailable" }, 503);
  }
}

export async function POST(request: Request): Promise<Response> {
  const refused = await refusal();
  if (refused) return refused;
  try {
    const result = await service.add(await readBody(request));
    return "entry" in result ? reply({ entry: result.entry }, 200) : failure(result.problem);
  } catch {
    return reply({ error: "unavailable" }, 503);
  }
}

export async function PUT(request: Request): Promise<Response> {
  const refused = await refusal();
  if (refused) return refused;
  try {
    const result = await service.start(paramOf(request, "taskId"));
    return "timer" in result ? reply({ timer: result.timer, now: result.now }, 200) : failure(result.problem);
  } catch {
    return reply({ error: "unavailable" }, 503);
  }
}

export async function DELETE(request: Request): Promise<Response> {
  const refused = await refusal();
  if (refused) return refused;
  try {
    const taskId = paramOf(request, "taskId");
    const id = paramOf(request, "id");
    if ((taskId === undefined) === (id === undefined)) return failure("invalid");
    if (taskId !== undefined) {
      const result = await service.stop(taskId);
      return "entry" in result ? reply({ entry: result.entry }, 200) : failure(result.problem);
    }
    const removed = await service.removeEntry(id);
    if (removed === "deleted") return reply({ deleted: true }, 200);
    return failure(removed === "not-found" ? "not-found" : "invalid");
  } catch {
    return reply({ error: "unavailable" }, 503);
  }
}
