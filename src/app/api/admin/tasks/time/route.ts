import { getPanelState } from "@/lib/auth";
import { guarded, ownerRefusal, paramOf, problemReply, readBody, reply } from "@/lib/server/adminRoute";
import { createTaskTimeService } from "@/lib/server/taskTimeStore";

export const dynamic = "force-dynamic";

const service = createTaskTimeService();
const refusal = ownerRefusal(getPanelState);

const STATUSES = { "too-many": 409, "timer-running": 409, "not-found": 404 };

export async function GET(): Promise<Response> {
  const refused = await refusal();
  if (refused) return refused;
  return guarded(async () => {
    const { entries, timers, now } = await service.list();
    return reply({ entries, timers, now }, 200);
  });
}

export async function POST(request: Request): Promise<Response> {
  const refused = await refusal();
  if (refused) return refused;
  return guarded(async () => {
    const result = await service.add(await readBody(request));
    return "entry" in result ? reply({ entry: result.entry }, 200) : problemReply(result.problem, STATUSES);
  });
}

export async function PUT(request: Request): Promise<Response> {
  const refused = await refusal();
  if (refused) return refused;
  return guarded(async () => {
    const result = await service.start(paramOf(request, "taskId"));
    return "timer" in result
      ? reply({ timer: result.timer, now: result.now }, 200)
      : problemReply(result.problem, STATUSES);
  });
}

export async function DELETE(request: Request): Promise<Response> {
  const refused = await refusal();
  if (refused) return refused;
  return guarded(async () => {
    const taskId = paramOf(request, "taskId");
    const id = paramOf(request, "id");
    if ((taskId === undefined) === (id === undefined)) return problemReply("invalid", STATUSES);
    if (taskId !== undefined) {
      const result = await service.stop(taskId);
      return "entry" in result ? reply({ entry: result.entry }, 200) : problemReply(result.problem, STATUSES);
    }
    const removed = await service.removeEntry(id);
    if (removed === "deleted") return reply({ deleted: true }, 200);
    return problemReply(removed === "not-found" ? "not-found" : "invalid", STATUSES);
  });
}
