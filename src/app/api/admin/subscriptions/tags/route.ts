import { getPanelState } from "@/lib/auth";
import { deleteReply, guarded, ownerRefusal, paramOf, problemReply, readBody, reply } from "@/lib/server/adminRoute";
import { createSubscriptionTagService } from "@/lib/server/subscriptionTagStore";

export const dynamic = "force-dynamic";

const service = createSubscriptionTagService();
const refusal = ownerRefusal(getPanelState);

export async function GET(): Promise<Response> {
  const refused = await refusal();
  if (refused) return refused;
  return guarded(async () => {
    const { tags, links } = await service.list();
    return reply({ tags, links }, 200);
  });
}

export async function POST(request: Request): Promise<Response> {
  const refused = await refusal();
  if (refused) return refused;
  return guarded(async () => {
    const result = await service.add(await readBody(request));
    if ("tag" in result) return reply({ tag: result.tag }, 200);
    return problemReply(result.problem, { duplicate: 409 });
  });
}

export async function PUT(request: Request): Promise<Response> {
  const refused = await refusal();
  if (refused) return refused;
  return guarded(async () => {
    const result = await service.change(paramOf(request, "id"), await readBody(request));
    if ("tag" in result) return reply({ tag: result.tag }, 200);
    return problemReply(result.problem, { duplicate: 409, "not-found": 404 });
  });
}

export async function DELETE(request: Request): Promise<Response> {
  const refused = await refusal();
  if (refused) return refused;
  return guarded(async () => deleteReply(await service.remove(paramOf(request, "id")), { "not-found": 404 }));
}

export async function PATCH(request: Request): Promise<Response> {
  const refused = await refusal();
  if (refused) return refused;
  return guarded(async () => {
    const result = await service.setTag(paramOf(request, "subscriptionId"), await readBody(request));
    if ("tagId" in result) return reply({ tagId: result.tagId }, 200);
    return problemReply(result.problem, { "not-found": 404, "tag-not-found": 404 });
  });
}
