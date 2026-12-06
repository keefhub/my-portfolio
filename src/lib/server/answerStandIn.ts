import "server-only";
import { wait } from "@/lib/server/standInMarkers";

// The test run's stand-in for the answer service's event stream (the answer module reads it like the real one).

const STAND_IN_PIECE_CODE_POINTS = 5;

function eventText(type: string, data: Record<string, unknown>): string {
  return "event: " + type + "\ndata: " + JSON.stringify({ type, ...data }) + "\n\n";
}

// The stand-in's event text, in the provider's order. Every wait is cut at the time left; when no time is left the
// events end before `message_stop`, which the reader counts as unreachable.
export async function* standInEvents(
  text: string,
  stopReason: string,
  chunkMs: number | null,
  cutAfter: number | null,
  deadline: number,
): AsyncGenerator<string> {
  const points = Array.from(text);
  const pieces: string[] = [];
  for (let index = 0; index < points.length; index += STAND_IN_PIECE_CODE_POINTS) {
    pieces.push(points.slice(index, index + STAND_IN_PIECE_CODE_POINTS).join(""));
  }
  const waitWithin = async (ms: number): Promise<boolean> => {
    const left = deadline - Date.now();
    if (left <= 0) return false;
    await wait(Math.min(ms, left));
    return ms < left;
  };
  yield eventText("message_start", { message: { role: "assistant", content: [] } });
  yield eventText("content_block_start", { index: 0, content_block: { type: "text", text: "" } });
  for (let index = 0; index < pieces.length; index++) {
    if (index > 0 && chunkMs !== null && !(await waitWithin(chunkMs))) return;
    yield eventText("content_block_delta", { index: 0, delta: { type: "text_delta", text: pieces[index] } });
    if (cutAfter !== null && index + 1 === cutAfter) {
      if (chunkMs !== null && !(await waitWithin(chunkMs))) return;
      yield eventText("error", { error: { type: "overloaded_error" } });
      return;
    }
  }
  if (deadline - Date.now() <= 0) return;
  yield eventText("content_block_stop", { index: 0 });
  yield eventText("message_delta", { delta: { stop_reason: stopReason } });
  yield eventText("message_stop", {});
}
