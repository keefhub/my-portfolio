import { ASK_TURN_CAP, type AskAnswer, type AskSource, type AskTurn } from "@/lib/admin/ask";
import { ChatNotFoundError } from "@/lib/admin/chats";
import { splitLines } from "@/lib/admin/lines";
import { hasOnlyKeys, isObject, requestFailure } from "@/lib/admin/wire";

export type AskOptions = {
  courses?: readonly string[];
  turns?: readonly AskTurn[];
  chatId?: string | null;
  onText?: (text: string) => void;
};

export type AskStore = { ask(question: string, options?: AskOptions): Promise<AskAnswer> };

const DEFAULT_URL = "/api/admin/study-notes/ask/";
const TIMEOUT_MS = 15000;
const STREAM_TYPE = "application/x-ndjson";

function readSource(value: unknown): AskSource {
  if (!isObject(value) || typeof value.id !== "string" || typeof value.title !== "string") throw requestFailure();
  if (hasOnlyKeys(value, ["id", "title", "course"]) && typeof value.course === "string") {
    return { id: value.id, title: value.title, course: value.course };
  }
  if (hasOnlyKeys(value, ["id", "title", "status"]) && (value.status === "Published" || value.status === "Draft")) {
    return { id: value.id, title: value.title, status: value.status };
  }
  if (hasOnlyKeys(value, ["id", "title", "kind"]) && value.kind === "task") {
    return { id: value.id, title: value.title, kind: "task" };
  }
  throw requestFailure();
}

function readAnswer(body: unknown): AskAnswer {
  if (!isObject(body)) throw requestFailure();
  if (body.status === "not-covered" && hasOnlyKeys(body, ["status"])) return { kind: "not-covered" };
  if (body.status === "course-empty" && hasOnlyKeys(body, ["status"])) return { kind: "course-empty" };
  if (
    body.status === "answered" &&
    hasOnlyKeys(body, ["status", "answer", "sources"]) &&
    typeof body.answer === "string" &&
    Array.isArray(body.sources)
  ) {
    return { kind: "answered", answer: body.answer, sources: (body.sources as unknown[]).map(readSource) };
  }
  throw requestFailure();
}

function parseLine(line: string): unknown {
  try {
    return JSON.parse(line) as unknown;
  } catch {
    throw requestFailure();
  }
}

// One line of the streamed reply: a text piece (passed on), the final line (the answer) or anything else (a failure).
function readLine(line: string, onText: ((text: string) => void) | undefined): AskAnswer | null {
  const value = parseLine(line);
  if (!isObject(value)) throw requestFailure();
  if (value.type === "text" && hasOnlyKeys(value, ["type", "text"]) && typeof value.text === "string") {
    onText?.(value.text);
    return null;
  }
  if (value.type === "done") {
    const rest: Record<string, unknown> = { ...value };
    delete rest.type;
    return readAnswer(rest);
  }
  throw requestFailure();
}

async function* decodedChunks(reader: ReadableStreamDefaultReader<Uint8Array>): AsyncGenerator<string> {
  const decoder = new TextDecoder();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    yield decoder.decode(value, { stream: true });
  }
  const rest = decoder.decode();
  if (rest !== "") yield rest;
}

async function readStream(response: Response, onText: ((text: string) => void) | undefined): Promise<AskAnswer> {
  if (response.body === null) throw requestFailure();
  const reader = response.body.getReader();
  let result: AskAnswer | null = null;
  try {
    for await (const line of splitLines(decodedChunks(reader), "\n", { keepRest: true })) {
      if (line.trim() === "") continue;
      if (result !== null) throw requestFailure();
      result = readLine(line, onText);
    }
  } catch {
    try {
      await reader.cancel();
    } catch {
      // Already closed.
    }
    throw requestFailure();
  }
  if (result === null) throw requestFailure();
  return result;
}

export function createHttpAskStore(url: string = DEFAULT_URL): AskStore {
  return {
    async ask(question, options = {}) {
      const body: Record<string, unknown> = { question };
      if (options.courses !== undefined && options.courses.length > 0) body.courses = [...options.courses];
      if (typeof options.chatId === "string") {
        body.chatId = options.chatId;
      } else if (options.turns !== undefined && options.turns.length > 0) {
        body.turns = options.turns.slice(-ASK_TURN_CAP).map((turn) => ({ question: turn.question, answer: turn.answer }));
      }
      body.stream = true;
      let response: Response;
      try {
        response = await fetch(url, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(body),
          cache: "no-store",
          signal: AbortSignal.timeout(TIMEOUT_MS),
        });
      } catch {
        throw requestFailure();
      }
      if (response.status === 404 && typeof options.chatId === "string") throw new ChatNotFoundError();
      if (response.status !== 200) throw requestFailure();
      const type = response.headers.get("content-type") ?? "";
      if (type.toLowerCase().startsWith(STREAM_TYPE)) return readStream(response, options.onText);
      let json: unknown;
      try {
        json = await response.json();
      } catch {
        throw requestFailure();
      }
      return readAnswer(json);
    },
  };
}
