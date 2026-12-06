import "server-only";
import { STUDY_MAX_ITEMS } from "@/lib/admin/study";
import { createReceivedLog, failureOfStatus, integerOf, keyMode, readMarker, wait } from "@/lib/server/standInMarkers";

// The only file that names the answer setting, the answer provider's address and the model. The format of the request
// and the answer below is written from the provider's public documentation and is unproven from the build session:
// the owner's real-key check settles it. It writes nothing to the console, so no key, header, question or note text
// can reach a log, and it stores nothing (the stand-in's `received.jsonl` of the test run is the one test-only record).

export const ANSWER_MODEL = "claude-haiku-5-5";
export const NOT_COVERED_SENTINEL = "NOT_COVERED";

export type AnswerPart = { headingPath: string; content: string };
export type AnswerFailure = "not-set-up" | "unreachable" | "refused";
export type AnswerResult = { ok: true; text: string } | { ok: false; kind: AnswerFailure };

const ENDPOINT = "https://api.anthropic.com/v1/messages";
const API_VERSION = "2026-10-21";
const MAX_TOKENS = 1024;
const DEFAULT_BUDGET_MS = 6500;
const BUILT_IN_REPLY_CODE_POINTS = 400;
const STUDY_BUDGET_MS = 8000;
const STUDY_MAX_TOKENS = 2048;

const SYSTEM_TEXT =
  "You answer one question for a student, using only the note passages supplied in the message. Use nothing else: no general knowledge and no guessing. Answer in plain text, briefly and directly. If the passages do not contain the answer, reply with exactly NOT_COVERED and nothing else. Do not list or name sources; the app shows them.";

const STUDY_SYSTEM_TEXT =
  "You write practice material for a student, using only the numbered note passages supplied in the message. Use nothing else: no general knowledge and no guessing. Write at most " + STUDY_MAX_ITEMS + " items. For quiz questions an item is a question with its answer; for flashcards an item is a front (the prompt) and its back (the answer). Reply with JSON only, in exactly this shape: {\"items\":[{\"prompt\":\"…\",\"answer\":\"…\",\"source\":1}]} where source is the number of the passage the item comes from. If the passages support no item, reply with exactly NOT_COVERED and nothing else. Do not name sources in the text; the app shows them.";

const FAILED_UNREACHABLE: AnswerResult = { ok: false, kind: "unreachable" };
const FAILED_NOT_SET_UP: AnswerResult = { ok: false, kind: "not-set-up" };

function numberedNotes(parts: AnswerPart[]): string {
  return parts.map((part, index) => "[" + (index + 1) + "] " + part.headingPath + "\n" + part.content).join("\n\n");
}

function messageBody(maxTokens: number, system: string, userText: string) {
  return {
    model: ANSWER_MODEL,
    max_tokens: maxTokens,
    output_config: { effort: "low" },
    system,
    messages: [{ role: "user", content: userText }],
  };
}

// Turns a provider answer into its text, or null when it is not a finished, non-empty text answer.
function readAnswer(answer: unknown): string | null {
  if (typeof answer !== "object" || answer === null) return null;
  const { stop_reason: stopReason, content } = answer as { stop_reason?: unknown; content?: unknown };
  if (stopReason !== "end_turn" || !Array.isArray(content)) return null;
  let text = "";
  for (const item of content) {
    if (typeof item !== "object" || item === null) continue;
    const block = item as { type?: unknown; text?: unknown };
    if (block.type !== "text") continue;
    if (typeof block.text !== "string") return null;
    text += block.text;
  }
  const trimmed = text.trim();
  return trimmed === "" ? null : trimmed;
}

async function requestAnswer(key: string, body: unknown, timeoutMs: number): Promise<AnswerResult> {
  let response: Response;
  try {
    response = await fetch(ENDPOINT, {
      method: "POST",
      headers: { "x-api-key": key, "anthropic-version": API_VERSION, "content-type": "application/json" },
      body: JSON.stringify(body),
      cache: "no-store",
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch {
    return FAILED_UNREACHABLE;
  }
  if (response.status >= 400) {
    // The body of a failed answer is never read or kept.
    void response.body?.cancel().catch(() => undefined);
    return { ok: false, kind: failureOfStatus(response.status) };
  }
  if (response.status < 200 || response.status > 299) {
    void response.body?.cancel().catch(() => undefined);
    return FAILED_UNREACHABLE;
  }
  let answer: unknown;
  try {
    answer = await response.json();
  } catch {
    return FAILED_UNREACHABLE;
  }
  const text = readAnswer(answer);
  return text === null ? FAILED_UNREACHABLE : { ok: true, text };
}

// ---- the stand-in used by the test run: `stand-in:` followed by a directory of marker files ----

const appendLine = createReceivedLog();

function appendReceived(directory: string, request: unknown): Promise<void> {
  return appendLine(directory, JSON.stringify({ body: request }) + "\n");
}

async function standInReply(
  directory: string,
  request: unknown,
  parts: AnswerPart[],
  timeoutMs: number,
  builtIn: () => string,
): Promise<AnswerResult> {
  try {
    if ((await readMarker(directory, "unset")) !== null) return FAILED_NOT_SET_UP;
    if (parts.length === 0) return FAILED_UNREACHABLE;
    const replyText = await readMarker(directory, "reply-text");
    const stopReasonText = await readMarker(directory, "stop-reason");
    const delay = integerOf(await readMarker(directory, "delay-ms"));
    await appendReceived(directory, request);
    if (delay !== null) {
      await wait(Math.min(delay, timeoutMs));
      if (delay >= timeoutMs) return FAILED_UNREACHABLE;
    }
    if ((await readMarker(directory, "down")) !== null) return FAILED_UNREACHABLE;
    const text = replyText !== null ? replyText : builtIn();
    const reply = {
      stop_reason: stopReasonText !== null ? stopReasonText.trim() : "end_turn",
      content: [{ type: "text", text }],
    };
    const read = readAnswer(reply);
    return read === null ? FAILED_UNREACHABLE : { ok: true, text: read };
  } catch {
    return FAILED_UNREACHABLE;
  }
}

// Sends one prepared request: to the stand-in in the test run, to the answer service otherwise.
async function dispatch(
  body: ReturnType<typeof messageBody>,
  parts: AnswerPart[],
  budgetMs: number,
  capMs: number,
  builtIn: () => string,
): Promise<AnswerResult> {
  const current = keyMode(process.env.ANTHROPIC_API_KEY);
  if (current.kind === "not-set-up") return FAILED_NOT_SET_UP;
  const timeoutMs = Math.min(capMs, budgetMs);
  if (current.kind === "stand-in") return standInReply(current.directory, body, parts, timeoutMs, builtIn);
  if (parts.length === 0 || !(timeoutMs > 0)) return FAILED_UNREACHABLE;
  return requestAnswer(current.key, body, timeoutMs);
}

function builtInAnswer(parts: AnswerPart[]): string {
  return "From your notes: " + Array.from(parts[0].content).slice(0, BUILT_IN_REPLY_CODE_POINTS).join("");
}

export async function answerFromParts(
  question: string,
  parts: AnswerPart[],
  budgetMs: number = DEFAULT_BUDGET_MS,
): Promise<AnswerResult> {
  const body = messageBody(MAX_TOKENS, SYSTEM_TEXT, "Question: " + question + "\n\nNotes:\n\n" + numberedNotes(parts));
  return dispatch(body, parts, budgetMs, DEFAULT_BUDGET_MS, () => builtInAnswer(parts));
}

// ---- study material: quiz questions or flashcards written from the numbered passages ----

function builtInStudyReply(kind: "quiz" | "flashcards", parts: AnswerPart[]): string {
  const items = parts.slice(0, STUDY_MAX_ITEMS).map((part, index) => ({
    prompt: kind === "quiz" ? "Question about " + part.headingPath + "?" : "Card: " + part.headingPath,
    answer: Array.from(part.content).slice(0, BUILT_IN_REPLY_CODE_POINTS).join(""),
    source: index + 1,
  }));
  return JSON.stringify({ items });
}

export async function studyFromParts(
  kind: "quiz" | "flashcards",
  topic: string | null,
  parts: AnswerPart[],
  budgetMs: number = STUDY_BUDGET_MS,
): Promise<AnswerResult> {
  const label = kind === "quiz" ? "Kind: quiz questions" : "Kind: flashcards";
  const userText = label + "\n" + (topic !== null ? "Topic: " + topic + "\n" : "") + "\nNotes:\n\n" + numberedNotes(parts);
  const body = messageBody(STUDY_MAX_TOKENS, STUDY_SYSTEM_TEXT, userText);
  return dispatch(body, parts, budgetMs, STUDY_BUDGET_MS, () => builtInStudyReply(kind, parts));
}

// ---- summaries: one plain-text summary written from the numbered passages, with the numbers of the passages it used ----

const SUMMARY_BUDGET_MS = 8000;
const SUMMARY_MAX_TOKENS = 2048;
const SUMMARY_BUILT_IN_PARTS = 12;

const SUMMARY_SYSTEM_TEXT =
  "You write one summary for a student, using only the numbered note passages supplied in the message. Use nothing else: no general knowledge and no guessing. Write one summary of the main points as plain text, with no Markdown, of at most 300 words. Reply with JSON only, in exactly this shape: {\"summary\":\"…\",\"sources\":[1,2]} where sources lists the numbers of the passages the summary actually used. If the passages support no summary, reply with exactly NOT_COVERED and nothing else. Do not name sources in the summary text; the app shows them.";

function builtInSummaryReply(parts: AnswerPart[]): string {
  const used = parts.slice(0, SUMMARY_BUILT_IN_PARTS);
  const summary = used.map((part) => Array.from(part.content).slice(0, BUILT_IN_REPLY_CODE_POINTS).join("")).join("\n");
  return JSON.stringify({ summary, sources: used.map((_, index) => index + 1) });
}

export async function summaryFromParts(
  topic: string | null,
  parts: AnswerPart[],
  budgetMs: number = SUMMARY_BUDGET_MS,
): Promise<AnswerResult> {
  const userText = "Task: summary\n" + (topic !== null ? "Topic: " + topic + "\n" : "") + "\nNotes:\n\n" + numberedNotes(parts);
  const body = messageBody(SUMMARY_MAX_TOKENS, SUMMARY_SYSTEM_TEXT, userText);
  return dispatch(body, parts, budgetMs, SUMMARY_BUDGET_MS, () => builtInSummaryReply(parts));
}
