import { getPanelState } from "@/lib/auth";
import { createReminderService, ReminderInvalidError, ReminderNotConfiguredError } from "@/lib/server/reminderStore";

export const dynamic = "force-dynamic";

const HEADERS = { "Cache-Control": "no-store" };

const service = createReminderService();

function reply(body: unknown, status: number): Response {
  return Response.json(body, { status, headers: HEADERS });
}

async function refusal(): Promise<Response | null> {
  const state = await getPanelState();
  if (state === "signed-out") return reply({ error: "not-signed-in" }, 401);
  if (state === "not-allowed") return reply({ error: "not-allowed" }, 403);
  return null;
}

async function readBody(request: Request): Promise<{ ok: true; body: unknown } | { ok: false }> {
  try {
    return { ok: true, body: await request.json() };
  } catch {
    return { ok: false };
  }
}

function failure(error: unknown): Response {
  if (error instanceof ReminderInvalidError) return reply({ error: "invalid" }, 400);
  if (error instanceof ReminderNotConfiguredError) return reply({ error: "not-configured" }, 409);
  return reply({ error: "unavailable" }, 503);
}

async function handle(
  request: Request,
  work: (body: unknown) => Promise<{ subscribed: boolean }>,
): Promise<Response> {
  const refused = await refusal();
  if (refused) return refused;
  const read = await readBody(request);
  if (!read.ok) return reply({ error: "invalid" }, 400);
  try {
    return reply(await work(read.body), 200);
  } catch (error) {
    return failure(error);
  }
}

export async function GET(): Promise<Response> {
  const refused = await refusal();
  if (refused) return refused;
  return reply(service.settings(), 200);
}

export function POST(request: Request): Promise<Response> {
  return handle(request, async (body) => ({ subscribed: await service.isOn(body) }));
}

export function PUT(request: Request): Promise<Response> {
  return handle(request, async (body) => {
    await service.turnOn(body);
    return { subscribed: true };
  });
}

export function DELETE(request: Request): Promise<Response> {
  return handle(request, async (body) => {
    await service.turnOff(body);
    return { subscribed: false };
  });
}
