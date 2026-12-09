import { isScheduler } from "@/lib/server/cronAuth";
import { createDailyReminderService } from "@/lib/server/dailyReminderStore";

export const dynamic = "force-dynamic";

const HEADERS = { "Cache-Control": "no-store" };

const service = createDailyReminderService();

function reply(body: unknown, status: number): Response {
  return Response.json(body, { status, headers: HEADERS });
}

export async function GET(request: Request): Promise<Response> {
  if (!isScheduler(request)) return reply({ error: "unauthorized" }, 401);
  try {
    return reply({ result: await service.run() }, 200);
  } catch {
    return reply({ error: "unavailable" }, 503);
  }
}
