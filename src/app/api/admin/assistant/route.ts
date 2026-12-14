import { getPanelState } from "@/lib/auth";
import { TURN_HEADER, encodeTurn } from "@/lib/admin/assistantThread";
import { guarded, ownerRefusal, readBody, reply } from "@/lib/server/adminRoute";
import { createAssistantService } from "@/lib/server/assistantStore";

export const dynamic = "force-dynamic";

const service = createAssistantService();
const refusal = ownerRefusal(getPanelState);

export async function POST(request: Request): Promise<Response> {
  const refused = await refusal();
  if (refused) return refused;
  return guarded(async () => {
    const answer = await service.propose(await readBody(request));
    if (answer.turn === null) {
      return answer.result.kind === "invalid" ? reply({ error: "invalid" }, 400) : reply({ error: "unavailable" }, 503);
    }
    const response = reply(answer.result, 200);
    response.headers.set(TURN_HEADER, encodeTurn(answer.turn));
    return response;
  });
}
