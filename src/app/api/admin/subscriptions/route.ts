import { getPanelState } from "@/lib/auth";
import { guarded, ownerRefusal, problemReply, readBody, reply } from "@/lib/server/adminRoute";
import { createSubscriptionService } from "@/lib/server/subscriptionStore";

export const dynamic = "force-dynamic";

const service = createSubscriptionService();
const refusal = ownerRefusal(getPanelState);

export async function GET(): Promise<Response> {
  const refused = await refusal();
  if (refused) return refused;
  return guarded(async () => reply({ subscriptions: await service.list() }, 200));
}

export async function POST(request: Request): Promise<Response> {
  const refused = await refusal();
  if (refused) return refused;
  return guarded(async () => {
    const result = await service.add(await readBody(request));
    if ("subscription" in result) return reply({ subscription: result.subscription }, 200);
    return problemReply(result.problem, {});
  });
}
