import { getPanelState } from "@/lib/auth";
import { guarded, ownerRefusal, problemReply, readBody, reply } from "@/lib/server/adminRoute";
import { createTaskMoveService } from "@/lib/server/taskMoveStore";

export const dynamic = "force-dynamic";

const service = createTaskMoveService();
const refusal = ownerRefusal(getPanelState);

export async function POST(request: Request): Promise<Response> {
  const refused = await refusal();
  if (refused) return refused;
  return guarded(async () => {
    const result = await service.move(await readBody(request));
    if ("tasks" in result) return reply({ tasks: result.tasks }, 200);
    return problemReply(result.problem, { invalid: 400 }, 404);
  });
}
