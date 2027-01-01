import { getPanelState } from "@/lib/auth";
import { guarded, ownerRefusal, problemReply, readBody, reply } from "@/lib/server/adminRoute";
import { createSubscriptionIncomeService } from "@/lib/server/subscriptionIncomeStore";

export const dynamic = "force-dynamic";

const service = createSubscriptionIncomeService();
const refusal = ownerRefusal(getPanelState);

export async function GET(): Promise<Response> {
  const refused = await refusal();
  if (refused) return refused;
  return guarded(async () => reply({ income: await service.read() }, 200));
}

export async function PUT(request: Request): Promise<Response> {
  const refused = await refusal();
  if (refused) return refused;
  return guarded(async () => {
    const result = await service.replace(await readBody(request));
    if ("income" in result) return reply({ income: result.income }, 200);
    return problemReply(result.problem, {});
  });
}
