import { getPanelState } from "@/lib/auth";
import { deleteReply, guarded, ownerRefusal, paramOf, problemReply, readBody, reply } from "@/lib/server/adminRoute";
import { createSpendingOffsetService } from "@/lib/server/spendingStore";

export const dynamic = "force-dynamic";

const service = createSpendingOffsetService();
const refusal = ownerRefusal(getPanelState);
const STATUSES = { "card-not-found": 404, "not-found": 404 };

export async function GET(): Promise<Response> {
  const refused = await refusal();
  if (refused) return refused;
  return guarded(async () => {
    const { offsets } = await service.list();
    return reply({ offsets }, 200);
  });
}

export async function POST(request: Request): Promise<Response> {
  const refused = await refusal();
  if (refused) return refused;
  return guarded(async () => {
    const result = await service.add(await readBody(request));
    if ("offset" in result) return reply({ offset: result.offset }, 200);
    return problemReply(result.problem, STATUSES);
  });
}

export async function PUT(request: Request): Promise<Response> {
  const refused = await refusal();
  if (refused) return refused;
  return guarded(async () => {
    const result = await service.change(paramOf(request, "id"), await readBody(request));
    if ("offset" in result) return reply({ offset: result.offset }, 200);
    return problemReply(result.problem, STATUSES);
  });
}

export async function DELETE(request: Request): Promise<Response> {
  const refused = await refusal();
  if (refused) return refused;
  return guarded(async () => deleteReply(await service.remove(paramOf(request, "id")), { "not-found": 404 }));
}
