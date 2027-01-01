import { getPanelState } from "@/lib/auth";
import { deleteReply, guarded, ownerRefusal, paramOf, problemReply, readBody, reply } from "@/lib/server/adminRoute";
import { createTaskService } from "@/lib/server/taskStore";

export const dynamic = "force-dynamic";

const service = createTaskService();
const refusal = ownerRefusal(getPanelState);

const STATUSES = { "column-not-found": 404, "not-found": 404, "sprint-not-found": 404 };

function written(result: { task: unknown } | { problem: string }): Response {
  return "task" in result ? reply({ task: result.task }, 200) : problemReply(result.problem, STATUSES);
}

export async function GET(): Promise<Response> {
  const refused = await refusal();
  if (refused) return refused;
  return guarded(async () => reply({ tasks: await service.list() }, 200));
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

export async function DELETE(request: Request): Promise<Response> {
  const refused = await refusal();
  if (refused) return refused;
  return guarded(async () => deleteReply(await service.remove(paramOf(request, "id")), STATUSES));
}
