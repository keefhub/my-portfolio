import { getPanelState } from "@/lib/auth";
import { guarded, ownerRefusal, readBody, reply } from "@/lib/server/adminRoute";
import { createAssistantService } from "@/lib/server/assistantStore";

export const dynamic = "force-dynamic";

const service = createAssistantService();
const refusal = ownerRefusal(getPanelState);

export async function POST(request: Request): Promise<Response> {
  const refused = await refusal();
  if (refused) return refused;
  return guarded(async () => {
    const result = await service.propose(await readBody(request));
    if (result.kind === "invalid") return reply({ error: "invalid" }, 400);
    if (result.kind === "unavailable") return reply({ error: "unavailable" }, 503);
    return reply(result, 200);
  });
}
