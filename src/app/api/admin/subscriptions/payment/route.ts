import { getPanelState } from "@/lib/auth";
import { guarded, ownerRefusal, paramOf, problemReply, readBody, reply } from "@/lib/server/adminRoute";
import { createSubscriptionPaymentService } from "@/lib/server/subscriptionPaymentStore";

export const dynamic = "force-dynamic";

const service = createSubscriptionPaymentService();
const refusal = ownerRefusal(getPanelState);

export async function GET(): Promise<Response> {
  const refused = await refusal();
  if (refused) return refused;
  return guarded(async () => {
    const { payments, cards } = await service.list();
    return reply({ payments, cards }, 200);
  });
}

export async function PUT(request: Request): Promise<Response> {
  const refused = await refusal();
  if (refused) return refused;
  return guarded(async () => {
    const result = await service.set(paramOf(request, "subscriptionId"), await readBody(request));
    if ("payer" in result) return reply({ payer: result.payer }, 200);
    return problemReply(result.problem, { "not-found": 404, "card-not-found": 404 });
  });
}
