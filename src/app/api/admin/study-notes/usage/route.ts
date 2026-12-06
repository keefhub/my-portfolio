import { getPanelState } from "@/lib/auth";
import { readUsage } from "@/lib/server/usageStore";

export const dynamic = "force-dynamic";

function reply(body: unknown, status: number): Response {
  return Response.json(body, { status, headers: { "Cache-Control": "no-store" } });
}

export async function GET(): Promise<Response> {
  const state = await getPanelState();
  if (state === "signed-out") return reply({ error: "not-signed-in" }, 401);
  if (state === "not-allowed") return reply({ error: "not-allowed" }, 403);
  try {
    return reply(await readUsage(), 200);
  } catch {
    return reply({ error: "unavailable" }, 503);
  }
}
