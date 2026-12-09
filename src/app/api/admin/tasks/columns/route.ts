import { getPanelState } from "@/lib/auth";
import { deleteReply, guarded, ownerRefusal, paramOf, problemReply, readBody, reply } from "@/lib/server/adminRoute";
import { createTaskColumnService } from "@/lib/server/taskColumnStore";

export const dynamic = "force-dynamic";

const service = createTaskColumnService();
const refusal = ownerRefusal(getPanelState);

const STATUSES = { duplicate: 409, "not-found": 404, "has-tasks": 409 };

function written(result: { column: unknown } | { problem: string }): Response {
  return "column" in result ? reply({ column: result.column }, 200) : problemReply(result.problem, STATUSES);
}

export async function GET(): Promise<Response> {
  const refused = await refusal();
  if (refused) return refused;
  return guarded(async () => reply({ columns: await service.list() }, 200));
}

export async function POST(request: Request): Promise<Response> {
  const refused = await refusal();
  if (refused) return refused;
  return guarded(async () => written(await service.add(await readBody(request))));
}

export async function PUT(request: Request): Promise<Response> {
  const refused = await refusal();
  if (refused) return refused;
  return guarded(async () => written(await service.rename(paramOf(request, "id"), await readBody(request))));
}

export async function DELETE(request: Request): Promise<Response> {
  const refused = await refusal();
  if (refused) return refused;
  return guarded(async () => deleteReply(await service.remove(paramOf(request, "id")), STATUSES));
}
