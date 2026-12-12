import { getPanelState } from "@/lib/auth";
import { guarded, ownerRefusal, readBody, reply } from "@/lib/server/adminRoute";
import { createAssistantService } from "@/lib/server/assistantStore";

export const dynamic = "force-dynamic";

const service = createAssistantService();
const refusal = ownerRefusal(getPanelState);

export async function POST(request: Request): Promise<Response> {
  const refused = await refusal();
  if (refused) return refused;
  return guarded(async () => {
    const result = await service.propose(await readBody(request));
    if (result.kind === "proposal") return reply({ kind: "proposal", proposal: result.proposal, more: result.more }, 200);
    if (result.kind === "edit") return reply({ kind: "edit", edit: result.edit }, 200);
    if (result.kind === "delete") return reply({ kind: "delete", deletion: result.deletion }, 200);
    if (result.kind === "cert-add") return reply({ kind: "cert-add", proposal: result.proposal }, 200);
    if (result.kind === "cert-edit") return reply({ kind: "cert-edit", edit: result.edit }, 200);
    if (result.kind === "cert-delete") return reply({ kind: "cert-delete", deletion: result.deletion }, 200);
    if (result.kind === "list-add") return reply({ kind: "list-add", section: result.section, proposal: result.proposal }, 200);
    if (result.kind === "list-edit") return reply({ kind: "list-edit", section: result.section, edit: result.edit }, 200);
    if (result.kind === "list-delete") {
      return reply({ kind: "list-delete", section: result.section, deletion: result.deletion }, 200);
    }
    if (result.kind === "profile-edit") return reply({ kind: "profile-edit", edit: result.edit }, 200);
    if (result.kind === "post-add") return reply({ kind: "post-add", proposal: result.proposal }, 200);
    if (result.kind === "post-edit") return reply({ kind: "post-edit", edit: result.edit }, 200);
    if (result.kind === "post-delete") return reply({ kind: "post-delete", deletion: result.deletion }, 200);
    if (result.kind === "note-add") return reply({ kind: "note-add", proposal: result.proposal }, 200);
    if (result.kind === "note-edit") return reply({ kind: "note-edit", edit: result.edit }, 200);
    if (result.kind === "note-delete") return reply({ kind: "note-delete", deletion: result.deletion }, 200);
    if (result.kind === "sub-add") return reply({ kind: "sub-add", proposal: result.proposal }, 200);
    if (result.kind === "sub-edit") return reply({ kind: "sub-edit", edit: result.edit }, 200);
    if (result.kind === "sub-delete") return reply({ kind: "sub-delete", deletion: result.deletion }, 200);
    if (result.kind === "message") return reply({ kind: "message", reason: result.reason, text: result.text }, 200);
    if (result.kind === "invalid") return reply({ error: "invalid" }, 400);
    return reply({ error: "unavailable" }, 503);
  });
}
