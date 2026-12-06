import { getPanelState } from "@/lib/auth";
import { createAskService, readAskInput, type AskInput, type AskOutcome } from "@/lib/server/askStore";

export const dynamic = "force-dynamic";

const HEADERS = { "Cache-Control": "no-store" };
const STREAM_HEADERS = { "Content-Type": "application/x-ndjson; charset=utf-8", "Cache-Control": "no-store, no-transform" };

const service = createAskService();

function reply(body: unknown, status: number): Response {
  return Response.json(body, { status, headers: HEADERS });
}

async function refusal(): Promise<Response | null> {
  const state = await getPanelState();
  if (state === "signed-out") return reply({ error: "not-signed-in" }, 401);
  if (state === "not-allowed") return reply({ error: "not-allowed" }, 403);
  return null;
}

function finalLine(outcome: AskOutcome): unknown {
  if (outcome.kind === "answered") return { type: "done", status: "answered", answer: outcome.answer, sources: outcome.sources };
  if (outcome.kind === "not-covered") return { type: "done", status: "not-covered" };
  if (outcome.kind === "course-empty") return { type: "done", status: "course-empty" };
  return { type: "error", error: "unavailable" };
}

// From here every failure is the final error line, never a status code: the 200 reply is returned before the answer
// is asked for. A write after the browser went away is ignored.
function streamedReply(input: AskInput): Response {
  const encoder = new TextEncoder();
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      const write = (line: unknown): void => {
        try {
          controller.enqueue(encoder.encode(JSON.stringify(line) + "\n"));
        } catch {
          // The reader is gone.
        }
      };
      const run = async (): Promise<void> => {
        let last: unknown;
        try {
          last = finalLine(await service.stream(input, (text) => write({ type: "text", text })));
        } catch {
          last = { type: "error", error: "unavailable" };
        }
        write(last);
        try {
          controller.close();
        } catch {
          // Already closed or cancelled.
        }
      };
      void run();
    },
  });
  return new Response(body, { status: 200, headers: STREAM_HEADERS });
}

export async function POST(request: Request): Promise<Response> {
  const refused = await refusal();
  if (refused) return refused;
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return reply({ error: "invalid" }, 400);
  }
  const input = readAskInput(body);
  if (input === "invalid") return reply({ error: "invalid" }, 400);
  if ((body as Record<string, unknown>).stream === true) return streamedReply(input);
  try {
    const outcome = await service.ask(body);
    if (outcome === "invalid") return reply({ error: "invalid" }, 400);
    if (outcome.kind === "answered") return reply({ status: "answered", answer: outcome.answer, sources: outcome.sources }, 200);
    if (outcome.kind === "not-covered") return reply({ status: "not-covered" }, 200);
    if (outcome.kind === "course-empty") return reply({ status: "course-empty" }, 200);
    return reply({ error: "unavailable" }, 503);
  } catch {
    return reply({ error: "unavailable" }, 503);
  }
}
