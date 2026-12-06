import "server-only";
import { appendFile, mkdir, readFile } from "node:fs/promises";
import path from "node:path";
import { standInPath } from "@/lib/server/standin";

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
const STAND_IN_PREFIX = "stand-in:";
const MAX_TOKENS = 1024;
const DEFAULT_BUDGET_MS = 6500;
const BUILT_IN_REPLY_CODE_POINTS = 400;
const STUDY_BUDGET_MS = 8000;
const STUDY_MAX_TOKENS = 2048;
const STUDY_MAX_ITEMS = 10;

const SYSTEM_TEXT =
  "You answer one question for a student, using only the note passages supplied in the message. Use nothing else: no general knowledge and no guessing. Answer in plain text, briefly and directly. If the passages do not contain the answer, reply with exactly NOT_COVERED and nothing else. Do not list or name sources; the app shows them.";

const STUDY_SYSTEM_TEXT =
  "You write practice material for a student, using only the numbered note passages supplied in the message. Use nothing else: no general knowledge and no guessing. Write at most 10 items. For quiz questions an item is a question with its answer; for flashcards an item is a front (the prompt) and its back (the answer). Reply with JSON only, in exactly this shape: {\"items\":[{\"prompt\":\"…\",\"answer\":\"…\",\"source\":1}]} where source is the number of the passage the item comes from. If the passages support no item, reply with exactly NOT_COVERED and nothing else. Do not name sources in the text; the app shows them.";

const FAILED_UNREACHABLE: AnswerResult = { ok: false, kind: "unreachable" };
const FAILED_NOT_SET_UP: AnswerResult = { ok: false, kind: "not-set-up" };

function userText(question: string, parts: AnswerPart[]): string {
  const notes = parts.map((part, index) => "[" + (index + 1) + "] " + part.headingPath + "\n" + part.content).join("\n\n");
  return "Question: " + question + "\n\nNotes:\n\n" + notes;
}

function requestBody(question: string, parts: AnswerPart[]) {
  return {
    model: ANSWER_MODEL,
    max_tokens: MAX_TOKENS,
    output_config: { effort: "low" },
    system: SYSTEM_TEXT,
    messages: [{ role: "user", content: userText(question, parts) }],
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

function failureOfStatus(status: number): AnswerFailure {
  if (status === 401 || status === 403 || status === 429 || status >= 500) return "unreachable";
  return "refused";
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

let receivedQueue: Promise<void> = Promise.resolve();

function appendReceived(directory: string, request: unknown): Promise<void> {
  const line = JSON.stringify({ body: request }) + "\n";
  const next = receivedQueue.then(async () => {
    await mkdir(directory, { recursive: true });
    await appendFile(path.join(directory, "received.jsonl"), line, "utf8");
  });
  receivedQueue = next.catch(() => undefined);
  return next;
}

// The text of a marker file, or null when the file is absent.
async function readMarker(directory: string, name: string): Promise<string | null> {
  try {
    return await readFile(path.join(directory, name), "utf8");
  } catch (error) {
    if (typeof error === "object" && error !== null && (error as { code?: unknown }).code === "ENOENT") return null;
    throw error;
  }
}

function integerOf(text: string | null): number | null {
  if (text === null || !/^\s*\d+\s*$/.test(text)) return null;
  const value = Number(text.trim());
  return Number.isSafeInteger(value) ? value : null;
}

function wait(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function standInAnswer(
  directory: string,
  request: ReturnType<typeof requestBody>,
  parts: AnswerPart[],
  timeoutMs: number,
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
    const text =
      replyText !== null
        ? replyText
        : "From your notes: " + Array.from(parts[0].content).slice(0, BUILT_IN_REPLY_CODE_POINTS).join("");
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

type Mode = { kind: "stand-in"; directory: string } | { kind: "real"; key: string } | { kind: "not-set-up" };

function mode(): Mode {
  const setting = process.env.ANTHROPIC_API_KEY;
  const directory = standInPath(setting);
  if (directory !== null) return { kind: "stand-in", directory };
  if (typeof setting !== "string") return { kind: "not-set-up" };
  const key = setting.trim();
  if (key === "" || key === STAND_IN_PREFIX) return { kind: "not-set-up" };
  return { kind: "real", key };
}

export async function answerFromParts(
  question: string,
  parts: AnswerPart[],
  budgetMs: number = DEFAULT_BUDGET_MS,
): Promise<AnswerResult> {
  const current = mode();
  if (current.kind === "not-set-up") return FAILED_NOT_SET_UP;
  const timeoutMs = Math.min(DEFAULT_BUDGET_MS, budgetMs);
  if (current.kind === "stand-in") {
    return standInAnswer(current.directory, requestBody(question, parts), parts, timeoutMs);
  }
  if (parts.length === 0 || !(timeoutMs > 0)) return FAILED_UNREACHABLE;
  return requestAnswer(current.key, requestBody(question, parts), timeoutMs);
}

// ---- study material: quiz questions or flashcards written from the numbered passages ----

function studyUserText(kind: "quiz" | "flashcards", topic: string | null, parts: AnswerPart[]): string {
  const notes = parts.map((part, index) => "[" + (index + 1) + "] " + part.headingPath + "\n" + part.content).join("\n\n");
  const label = kind === "quiz" ? "Kind: quiz questions" : "Kind: flashcards";
  return label + "\n" + (topic !== null ? "Topic: " + topic + "\n" : "") + "\nNotes:\n\n" + notes;
}

function studyRequestBody(kind: "quiz" | "flashcards", topic: string | null, parts: AnswerPart[]) {
  return {
    model: ANSWER_MODEL,
    max_tokens: STUDY_MAX_TOKENS,
    output_config: { effort: "low" },
    system: STUDY_SYSTEM_TEXT,
    messages: [{ role: "user", content: studyUserText(kind, topic, parts) }],
  };
}

function builtInStudyReply(kind: "quiz" | "flashcards", parts: AnswerPart[]): string {
  const items = parts.slice(0, STUDY_MAX_ITEMS).map((part, index) => ({
    prompt: kind === "quiz" ? "Question about " + part.headingPath + "?" : "Card: " + part.headingPath,
    answer: Array.from(part.content).slice(0, BUILT_IN_REPLY_CODE_POINTS).join(""),
    source: index + 1,
  }));
  return JSON.stringify({ items });
}

async function standInStudy(
  directory: string,
  kind: "quiz" | "flashcards",
  request: ReturnType<typeof studyRequestBody>,
  parts: AnswerPart[],
  timeoutMs: number,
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
    const text = replyText !== null ? replyText : builtInStudyReply(kind, parts);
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

export async function studyFromParts(
  kind: "quiz" | "flashcards",
  topic: string | null,
  parts: AnswerPart[],
  budgetMs: number = STUDY_BUDGET_MS,
): Promise<AnswerResult> {
  const current = mode();
  if (current.kind === "not-set-up") return FAILED_NOT_SET_UP;
  const timeoutMs = Math.min(STUDY_BUDGET_MS, budgetMs);
  const body = studyRequestBody(kind, topic, parts);
  if (current.kind === "stand-in") return standInStudy(current.directory, kind, body, parts, timeoutMs);
  if (parts.length === 0 || !(timeoutMs > 0)) return FAILED_UNREACHABLE;
  return requestAnswer(current.key, body, timeoutMs);
}

// ---- summaries: one plain-text summary written from the numbered passages, with the numbers of the passages it used ----

const SUMMARY_BUDGET_MS = 8000;
const SUMMARY_MAX_TOKENS = 2048;
const SUMMARY_BUILT_IN_PARTS = 12;

const SUMMARY_SYSTEM_TEXT =
  "You write one summary for a student, using only the numbered note passages supplied in the message. Use nothing else: no general knowledge and no guessing. Write one summary of the main points as plain text, with no Markdown, of at most 300 words. Reply with JSON only, in exactly this shape: {\"summary\":\"…\",\"sources\":[1,2]} where sources lists the numbers of the passages the summary actually used. If the passages support no summary, reply with exactly NOT_COVERED and nothing else. Do not name sources in the summary text; the app shows them.";

function summaryUserText(topic: string | null, parts: AnswerPart[]): string {
  const notes = parts.map((part, index) => "[" + (index + 1) + "] " + part.headingPath + "\n" + part.content).join("\n\n");
  return "Task: summary\n" + (topic !== null ? "Topic: " + topic + "\n" : "") + "\nNotes:\n\n" + notes;
}

function summaryRequestBody(topic: string | null, parts: AnswerPart[]) {
  return {
    model: ANSWER_MODEL,
    max_tokens: SUMMARY_MAX_TOKENS,
    output_config: { effort: "low" },
    system: SUMMARY_SYSTEM_TEXT,
    messages: [{ role: "user", content: summaryUserText(topic, parts) }],
  };
}

function builtInSummaryReply(parts: AnswerPart[]): string {
  const used = parts.slice(0, SUMMARY_BUILT_IN_PARTS);
  const summary = used.map((part) => Array.from(part.content).slice(0, BUILT_IN_REPLY_CODE_POINTS).join("")).join("\n");
  return JSON.stringify({ summary, sources: used.map((_, index) => index + 1) });
}

async function standInSummary(
  directory: string,
  request: ReturnType<typeof summaryRequestBody>,
  parts: AnswerPart[],
  timeoutMs: number,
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
    const text = replyText !== null ? replyText : builtInSummaryReply(parts);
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

export async function summaryFromParts(
  topic: string | null,
  parts: AnswerPart[],
  budgetMs: number = SUMMARY_BUDGET_MS,
): Promise<AnswerResult> {
  const current = mode();
  if (current.kind === "not-set-up") return FAILED_NOT_SET_UP;
  const timeoutMs = Math.min(SUMMARY_BUDGET_MS, budgetMs);
  const body = summaryRequestBody(topic, parts);
  if (current.kind === "stand-in") return standInSummary(current.directory, body, parts, timeoutMs);
  if (parts.length === 0 || !(timeoutMs > 0)) return FAILED_UNREACHABLE;
  return requestAnswer(current.key, body, timeoutMs);
}
