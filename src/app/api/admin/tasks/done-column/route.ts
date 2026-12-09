import { getPanelState } from "@/lib/auth";
import { guarded, ownerRefusal, problemReply, readBody, reply } from "@/lib/server/adminRoute";
import { createTaskDoneColumnService } from "@/lib/server/taskDoneColumnStore";

export const dynamic = "force-dynamic";

const service = createTaskDoneColumnService();
const refusal = ownerRefusal(getPanelState);

export async function GET(): Promise<Response> {
  const refused = await refusal();
  if (refused) return refused;
  return guarded(async () => {
    const { doneColumnId } = await service.get();
    return reply({ doneColumnId }, 200);
  });
}

export async function PUT(request: Request): Promise<Response> {
  const refused = await refusal();
  if (refused) return refused;
  return guarded(async () => {
    const result = await service.set(await readBody(request));
    if ("tasks" in result) return reply({ doneColumnId: result.doneColumnId, tasks: result.tasks }, 200);
    return problemReply(result.problem, { invalid: 400 }, 404);
  });
}
