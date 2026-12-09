import { guarded, reply } from "@/lib/server/adminRoute";
import { isScheduler } from "@/lib/server/cronAuth";
import { createDailyReminderService } from "@/lib/server/dailyReminderStore";

export const dynamic = "force-dynamic";

const service = createDailyReminderService();

export async function GET(request: Request): Promise<Response> {
  if (!isScheduler(request)) return reply({ error: "unauthorized" }, 401);
  return guarded(async () => reply({ result: await service.run() }, 200));
}
