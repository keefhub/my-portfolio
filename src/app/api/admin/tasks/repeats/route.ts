import { getPanelState } from "@/lib/auth";
import { guarded, ownerRefusal, reply } from "@/lib/server/adminRoute";
import { createTaskRepeatService } from "@/lib/server/taskRepeatStore";

export const dynamic = "force-dynamic";

const service = createTaskRepeatService();
const refusal = ownerRefusal(getPanelState);

export async function GET(): Promise<Response> {
  const refused = await refusal();
  if (refused) return refused;
  return guarded(async () => reply({ repeats: await service.list() }, 200));
}
