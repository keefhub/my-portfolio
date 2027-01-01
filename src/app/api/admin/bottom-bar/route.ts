import { getPanelState } from "@/lib/auth";
import { guarded, ownerRefusal, problemReply, readBody, reply } from "@/lib/server/adminRoute";
import { createBottomBarService } from "@/lib/server/bottomBarStore";

export const dynamic = "force-dynamic";

const service = createBottomBarService();
const refusal = ownerRefusal(getPanelState);

export async function GET(): Promise<Response> {
  const refused = await refusal();
  if (refused) return refused;
  return guarded(async () => reply({ sections: await service.read() }, 200));
}

export async function PUT(request: Request): Promise<Response> {
  const refused = await refusal();
  if (refused) return refused;
  return guarded(async () => {
    const result = await service.replace(await readBody(request));
    if ("sections" in result) return reply({ sections: result.sections }, 200);
    return problemReply(result.problem, {});
  });
}
