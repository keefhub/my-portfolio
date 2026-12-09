import { getPanelState } from "@/lib/auth";
import { deleteReply, guarded, ownerRefusal, paramOf, problemReply, readBody, reply } from "@/lib/server/adminRoute";
import { createTaskChecklistService } from "@/lib/server/taskChecklistStore";

export const dynamic = "force-dynamic";

const service = createTaskChecklistService();
const refusal = ownerRefusal(getPanelState);

const STATUSES = { "too-many": 409, "not-found": 404 };

function written(result: { item: unknown } | { problem: string }): Response {
  return "item" in result ? reply({ item: result.item }, 200) : problemReply(result.problem, STATUSES);
}

export async function GET(): Promise<Response> {
  const refused = await refusal();
  if (refused) return refused;
  return guarded(async () => reply({ items: await service.list() }, 200));
}

export async function POST(request: Request): Promise<Response> {
  const refused = await refusal();
  if (refused) return refused;
  return guarded(async () => written(await service.add(await readBody(request))));
}

export async function PUT(request: Request): Promise<Response> {
  const refused = await refusal();
  if (refused) return refused;
  return guarded(async () => written(await service.change(paramOf(request, "id"), await readBody(request))));
}

export async function PATCH(request: Request): Promise<Response> {
  const refused = await refusal();
  if (refused) return refused;
  return guarded(async () => written(await service.setDone(paramOf(request, "id"), await readBody(request))));
}

export async function DELETE(request: Request): Promise<Response> {
  const refused = await refusal();
  if (refused) return refused;
  return guarded(async () => deleteReply(await service.remove(paramOf(request, "id")), STATUSES));
}
