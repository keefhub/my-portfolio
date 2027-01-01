import { getPanelState } from "@/lib/auth";
import { deleteReply, guarded, ownerRefusal, paramOf, problemReply, readBody, reply } from "@/lib/server/adminRoute";
import { createSpendingCardService } from "@/lib/server/spendingStore";

export const dynamic = "force-dynamic";

const service = createSpendingCardService();
const refusal = ownerRefusal(getPanelState);

export async function GET(): Promise<Response> {
  const refused = await refusal();
  if (refused) return refused;
  return guarded(async () => {
    const { cards } = await service.list();
    return reply({ cards }, 200);
  });
}

export async function POST(request: Request): Promise<Response> {
  const refused = await refusal();
  if (refused) return refused;
  return guarded(async () => {
    const result = await service.add(await readBody(request));
    if ("card" in result) return reply({ card: result.card }, 200);
    return problemReply(result.problem, { duplicate: 409 });
  });
}

export async function PUT(request: Request): Promise<Response> {
  const refused = await refusal();
  if (refused) return refused;
  return guarded(async () => {
    const result = await service.change(paramOf(request, "id"), await readBody(request));
    if ("card" in result) return reply({ card: result.card }, 200);
    return problemReply(result.problem, { duplicate: 409, "not-found": 404 });
  });
}

export async function DELETE(request: Request): Promise<Response> {
  const refused = await refusal();
  if (refused) return refused;
  return guarded(async () => deleteReply(await service.remove(paramOf(request, "id")), { "not-found": 404 }));
}
