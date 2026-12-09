import { getPanelState } from "@/lib/auth";
import { deleteReply, guarded, ownerRefusal, paramOf, problemReply, readBody, reply } from "@/lib/server/adminRoute";
import { createTaskLinkService } from "@/lib/server/taskLinkStore";

export const dynamic = "force-dynamic";

const service = createTaskLinkService();
const refusal = ownerRefusal(getPanelState);

export async function GET(request: Request): Promise<Response> {
  const refused = await refusal();
  if (refused) return refused;
  const choices = new URL(request.url).searchParams.get("choices");
  if (choices !== null && choices !== "1") return reply({ error: "invalid" }, 400);
  return guarded(async () => {
    if (choices === "1") return reply({ choices: await service.choices() }, 200);
    return reply({ links: await service.list() }, 200);
  });
}

export async function POST(request: Request): Promise<Response> {
  const refused = await refusal();
  if (refused) return refused;
  return guarded(async () => {
    const result = await service.add(await readBody(request));
    if ("link" in result) return reply({ link: result.link }, 200);
    return problemReply(result.problem, {
      duplicate: 409,
      "too-many": 409,
      "task-not-found": 404,
      "target-not-found": 404,
    });
  });
}

export async function DELETE(request: Request): Promise<Response> {
  const refused = await refusal();
  if (refused) return refused;
  return guarded(async () => deleteReply(await service.remove(paramOf(request, "id")), { "not-found": 404 }));
}
