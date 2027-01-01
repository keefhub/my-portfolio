import { getPanelState } from "@/lib/auth";
import { deleteReply, guarded, ownerRefusal, paramOf, problemReply, readBody, reply } from "@/lib/server/adminRoute";
import { createTaskTagService } from "@/lib/server/taskTagStore";

export const dynamic = "force-dynamic";

const service = createTaskTagService();
const refusal = ownerRefusal(getPanelState);

const STATUSES = { duplicate: 409, "not-found": 404, "tag-not-found": 404 };

function written(result: { tag: unknown } | { problem: string }): Response {
  return "tag" in result ? reply({ tag: result.tag }, 200) : problemReply(result.problem, STATUSES);
}

export async function GET(): Promise<Response> {
  const refused = await refusal();
  if (refused) return refused;
  return guarded(async () => reply(await service.list(), 200));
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

export async function PATCH(request: Request): Promise<Response> {
  const refused = await refusal();
  if (refused) return refused;
  const taskId = paramOf(request, "taskId");
  if (taskId === undefined) return reply({ error: "invalid" }, 400);
  return guarded(async () => {
    const result = await service.setForTask(taskId, await readBody(request));
    return "tagIds" in result ? reply({ tagIds: result.tagIds }, 200) : problemReply(result.problem, STATUSES);
  });
}
