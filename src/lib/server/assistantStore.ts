import "server-only";
import { WEEKDAYS, dayOfWeek, readModelReply } from "@/lib/admin/assistant";
import type { AssistantReply } from "@/lib/admin/assistant";
import type { AssistantClientReply } from "@/lib/admin/assistantClient";
import { ASSISTANT_FAMILIES } from "@/lib/admin/assistantFamilies";
import type { ReaderContext, ReplyFamily } from "@/lib/admin/assistantFamily";
import { ASK_MESSAGES, ASK_REPEAT_LIMIT, resolvePick } from "@/lib/admin/assistantQuestion";
import { ownerWords, readAssistantRequest, turnFits } from "@/lib/admin/assistantThread";
import { parseModelText } from "@/lib/admin/assistantParse";
import { singaporeDay } from "@/lib/admin/singaporeDay";
import { assistantFromInstruction } from "@/lib/server/answer";
import { readBoard, readListEntries, readMoneyData, readNoteForAssistant, readNotesForAssistant, readPayersForAssistant, readPostsForAssistant, readProfileForAssistant, readSpendingAmounts } from "@/lib/server/assistantBoard";
import { readTaskSummary } from "@/lib/server/assistantTaskSummary";
import { createTaskTagService } from "@/lib/server/taskTagStore";
import { createTaskTimeService } from "@/lib/server/taskTimeStore";

// Turns one instruction into a checked proposal or a plain message. It only reads; it writes nothing.

// What a family's reader answers.
type ResultOf<F> = F extends ReplyFamily<infer R> ? R : never;

// Every reply the service can send: what each registered family answers, the task reader's reply and the two plain refusals.
export type AssistantResult = ResultOf<(typeof ASSISTANT_FAMILIES)[number]> | AssistantReply | { kind: "invalid" } | { kind: "unavailable" };

// The reply kinds the server can send and the ones the browser checks must be the same set: a kind on only one side is a
// type error here.
type Same<A, B> = [A] extends [B] ? ([B] extends [A] ? true : false) : false;
type MustBeTrue<T extends true> = T;
export type ReplyKindsMatch = MustBeTrue<Same<Exclude<AssistantResult["kind"], "invalid" | "unavailable">, AssistantClientReply["kind"]>>;

const WEEKDAY_NAMES = ["Sunday", ...WEEKDAYS.map((name) => name.charAt(0).toUpperCase() + name.slice(1))];

// Each kind the model may send belongs to one family, which reads the records it needs and checks the reply; the table and
// the kinds a cut-off reply is read as both come from what the families declare. A kind no family claims is read as a task.
const families: readonly ReplyFamily<AssistantResult>[] = ASSISTANT_FAMILIES;
const table = new Map<string, ReplyFamily<AssistantResult>>();
function claim(family: ReplyFamily<AssistantResult>): void {
  const kinds = Object.keys(family.facts);
  for (const kind of family.cutOffKinds) {
    if (!kinds.includes(kind)) throw new Error(`The kind ${kind} is read when cut off but not claimed.`);
  }
  for (const kind of kinds) {
    if (table.has(kind)) throw new Error(`The kind ${kind} is claimed twice.`);
    table.set(kind, family);
  }
}
families.forEach(claim);
const CUT_OFF_KINDS = families.flatMap((family) => family.cutOffKinds);

// What one proposal answers: the reply, and the model's own reply text for the browser's next turn (null on a refusal).
export type AssistantAnswer =
  | { result: { kind: "invalid" | "unavailable" }; turn: null }
  | { result: Exclude<AssistantResult, { kind: "invalid" | "unavailable" }>; turn: string };

type Request = NonNullable<ReturnType<typeof readAssistantRequest>>;
type Board = { tagNames: string[]; today: string; weekday: string; summary: Awaited<ReturnType<typeof readTaskSummary>> };
type Services = { tags: ReturnType<typeof createTaskTagService>; time: ReturnType<typeof createTaskTimeService> };

const REFUSED: AssistantAnswer = { result: { kind: "unavailable" }, turn: null };
const isRefusal = (result: AssistantResult): boolean => result.kind === "invalid" || result.kind === "unavailable";

// The tags, the clock and the task summary the request is built on; null when any of them cannot be read.
async function readBoardFor({ tags, time }: Services): Promise<Board | null> {
  try {
    const [tagRead, timeRead, summary] = await Promise.all([tags.list(), time.list(), readTaskSummary()]);
    const today = singaporeDay(new Date(timeRead.now));
    return { tagNames: tagRead.tags.map((tag) => tag.name), today, weekday: WEEKDAY_NAMES[dayOfWeek(today)], summary };
  } catch {
    return null;
  }
}

function contextOf(request: Request, board: Board, pick: number | null, candidates: string[]): ReaderContext {
  return {
    today: board.today,
    tagNames: board.tagNames,
    instruction: ownerWords(request),
    earlierFrom: request.turns.flatMap((turn) => parseModelText(turn.reply, CUT_OFF_KINDS).from ?? []),
    pick,
    candidates,
    readListEntries,
    readProfileForAssistant,
    readPostsForAssistant,
    readNotesForAssistant,
    readNoteForAssistant,
    readBoard,
    readPayersForAssistant,
    readMoneyData,
    readSpendingAmounts,
  };
}

function readText(text: string, context: ReaderContext): Promise<AssistantResult> {
  const reply = parseModelText(text, CUT_OFF_KINDS);
  const family = reply.kind === null ? undefined : table.get(reply.kind);
  return Promise.resolve(family === undefined ? readModelReply(reply, context) : family.read(reply, context));
}

// How many turns in a row, counting back from the last, carry the same model reply.
function repeatsOf(turns: Request["turns"], reply: string): number {
  let repeats = 0;
  for (let at = turns.length - 1; at >= 0 && turns[at].reply === reply; at--) repeats++;
  return repeats;
}

// An answer to a which-one question: the last turn's reply is read again, fresh, to learn the candidates, and the owner's
// words pick one. Null when the instruction is not such an answer; REFUSED when a read fails.
async function replayPick(request: Request, board: Board): Promise<AssistantAnswer | null> {
  const last = request.turns.length > 0 ? request.turns[request.turns.length - 1] : null;
  if (last === null || !table.has(parseModelText(last.reply, CUT_OFF_KINDS).kind ?? "")) return null;
  try {
    const candidates: string[] = [];
    const probe = await readText(last.reply, contextOf(request, board, null, candidates));
    if (isRefusal(probe)) return REFUSED;
    if (probe.kind !== "message" || probe.reason !== "ambiguous" || candidates.length === 0) return null;
    const index = resolvePick(request.instruction, candidates);
    if (index !== null) {
      const picked = await readText(last.reply, contextOf(request, board, index, []));
      return isRefusal(picked) ? REFUSED : { result: picked as Exclude<AssistantResult, { kind: "invalid" | "unavailable" }>, turn: last.reply };
    }
    if (repeatsOf(request.turns, last.reply) >= ASK_REPEAT_LIMIT) {
      return { result: { kind: "message", reason: "unclear", text: ASK_MESSAGES.giveUp }, turn: last.reply };
    }
    return null;
  } catch {
    return REFUSED;
  }
}

// One request to the answer service and the reading of its reply.
async function askModel(request: Request, board: Board): Promise<AssistantAnswer> {
  const { today, weekday, tagNames, summary } = board;
  const result = await assistantFromInstruction(request.instruction, { today, weekday, tagNames, summary, turns: request.turns });
  if (!result.ok || !turnFits(result.text)) return REFUSED;
  const answer = await readText(result.text, contextOf(request, board, null, []));
  if (answer.kind === "invalid" || answer.kind === "unavailable") return REFUSED;
  return { result: answer, turn: result.text };
}

export function createAssistantService(): { propose(body: unknown): Promise<AssistantAnswer> } {
  const services: Services = { tags: createTaskTagService(), time: createTaskTimeService() };
  return {
    async propose(body) {
      const request = readAssistantRequest(body);
      if (request === null) return { result: { kind: "invalid" }, turn: null };
      const board = await readBoardFor(services);
      if (board === null) return REFUSED;
      return (await replayPick(request, board)) ?? askModel(request, board);
    },
  };
}
