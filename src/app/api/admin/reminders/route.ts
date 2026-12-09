import { getPanelState } from "@/lib/auth";
import { ownerRefusal, readJsonBody, reply } from "@/lib/server/adminRoute";
import { createReminderService, ReminderInvalidError, ReminderNotConfiguredError } from "@/lib/server/reminderStore";

export const dynamic = "force-dynamic";

const service = createReminderService();
const refusal = ownerRefusal(getPanelState);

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
  const read = await readJsonBody(request);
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
