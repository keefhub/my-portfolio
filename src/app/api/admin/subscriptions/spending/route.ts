import { getPanelState } from "@/lib/auth";
import { guarded, ownerRefusal, paramOf, problemReply, readBody, reply } from "@/lib/server/adminRoute";
import { createSpendingAmountService } from "@/lib/server/spendingStore";

export const dynamic = "force-dynamic";

const service = createSpendingAmountService();
const refusal = ownerRefusal(getPanelState);

export async function GET(request: Request): Promise<Response> {
  const refused = await refusal();
  if (refused) return refused;
  return guarded(async () => {
    const result = await service.list(paramOf(request, "year"));
    if ("amounts" in result) return reply({ amounts: result.amounts }, 200);
    return problemReply(result.problem, {});
  });
}

export async function PUT(request: Request): Promise<Response> {
  const refused = await refusal();
  if (refused) return refused;
  return guarded(async () => {
    const result = await service.save(await readBody(request));
    if ("amount" in result) return reply({ amount: result.amount }, 200);
    return problemReply(result.problem, { "card-not-found": 404 });
  });
}
