import "server-only";
import { splitLines } from "@/lib/admin/lines";
import type { AssistantTurn } from "@/lib/admin/assistantThread";
import { STUDY_MAX_ITEMS } from "@/lib/admin/study";
import type { TaskSummary } from "@/lib/server/assistantTaskSummary";
import { standInEvents } from "@/lib/server/answerStandIn";
import { createReceivedLog, failureOfStatus, integerOf, keyMode, readMarker, wait } from "@/lib/server/standInMarkers";

// The only file that names the answer setting, the answer provider's address and the model. The format of the request
// and the answer below is written from the provider's public documentation and is unproven from the build session:
// the owner's real-key check settles it. It writes nothing to the console, so no key, header, question or note text
// can reach a log, and it stores nothing (the stand-in's `received.jsonl` of the test run is the one test-only record).

export const ANSWER_MODEL = "claude-haiku-5-5";
export const NOT_COVERED_SENTINEL = "NOT_COVERED";

// True when the reply is the bare not-covered sentinel (a trailing full stop is allowed).
export function isNotCovered(text: string): boolean {
  const trimmed = text.trim();
  return (trimmed.endsWith(".") ? trimmed.slice(0, -1) : trimmed) === NOT_COVERED_SENTINEL;
}

// True while the text so far (blank included) could still turn out to be the bare not-covered reply.
export function couldBecomeNotCovered(prefix: string): boolean {
  const trimmed = prefix.trim();
  return trimmed === "" || (NOT_COVERED_SENTINEL + ".").startsWith(trimmed);
}

export type AnswerPart = { headingPath: string; content: string };
export type AnswerFailure = "not-set-up" | "unreachable" | "refused";
export type AnswerResult = { ok: true; text: string } | { ok: false; kind: AnswerFailure };
export type AnswerTurn = { question: string; answer: string };

const ENDPOINT = "https://api.anthropic.com/v1/messages";
const API_VERSION = "2026-10-21";
const MAX_TOKENS = 1024;
const DEFAULT_BUDGET_MS = 6500;
const BUILT_IN_REPLY_CODE_POINTS = 400;
const STUDY_BUDGET_MS = 8000;
const STUDY_MAX_TOKENS = 2048;

const SYSTEM_TEXT =
  "You answer one question for a student, using only the note passages supplied in the message. Use nothing else: no general knowledge and no guessing. Answer in plain text, briefly and directly. When the passages are about what the question asks, answer from what they say, even if they cover it only in part; a request to summarise, explain or list the content is answered by summarising, explaining or listing what the passages say. Only if the passages have nothing to do with the question, reply with exactly NOT_COVERED and nothing else. Do not list or name sources; the app shows them. Earlier messages, when present, are earlier questions and answers of the same conversation: use them only to understand what the new question refers to, never as a source of facts.";

const STUDY_SYSTEM_TEXT =
  "You write practice material for a student, using only the numbered note passages supplied in the message. Use nothing else: no general knowledge and no guessing. Write at most " + STUDY_MAX_ITEMS + " items. For quiz questions an item is a question with its answer; for flashcards an item is a front (the prompt) and its back (the answer). Reply with JSON only, in exactly this shape: {\"items\":[{\"prompt\":\"…\",\"answer\":\"…\",\"source\":1}]} where source is the number of the passage the item comes from. If the passages support no item, reply with exactly NOT_COVERED and nothing else. Do not name sources in the text; the app shows them.";

const FAILED_UNREACHABLE: AnswerResult = { ok: false, kind: "unreachable" };
const FAILED_NOT_SET_UP: AnswerResult = { ok: false, kind: "not-set-up" };

function numberedNotes(parts: AnswerPart[]): string {
  return parts.map((part, index) => "[" + (index + 1) + "] " + part.headingPath + "\n" + part.content).join("\n\n");
}

type Message = { role: "user" | "assistant"; content: string };
type MessageBody = {
  model: string;
  max_tokens: number;
  output_config: { effort: "low" };
  system: string;
  messages: Message[];
  stream?: true;
};

// Earlier turns, oldest first, go before the one user message as alternating user and assistant messages.
function messageBody(maxTokens: number, system: string, userText: string, turns: readonly AnswerTurn[] = []): MessageBody {
  const messages: Message[] = [];
  for (const turn of turns) {
    messages.push({ role: "user", content: turn.question });
    messages.push({ role: "assistant", content: turn.answer });
  }
  messages.push({ role: "user", content: userText });
  return {
    model: ANSWER_MODEL,
    max_tokens: maxTokens,
    output_config: { effort: "low" },
    system,
    messages,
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
  body: MessageBody,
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

function answerBody(question: string, parts: AnswerPart[], turns: readonly AnswerTurn[]): MessageBody {
  return messageBody(MAX_TOKENS, SYSTEM_TEXT, "Question: " + question + "\n\nNotes:\n\n" + numberedNotes(parts), turns);
}

export async function answerFromParts(
  question: string,
  parts: AnswerPart[],
  budgetMs: number = DEFAULT_BUDGET_MS,
  turns: readonly AnswerTurn[] = [],
): Promise<AnswerResult> {
  const body = answerBody(question, parts, turns);
  return dispatch(body, parts, budgetMs, DEFAULT_BUDGET_MS, () => builtInAnswer(parts));
}

// ---- the streamed answer: the provider's server-sent events, read piece by piece ----

// Reads server-sent event text. Each text piece is passed to onText as it is read; the result is the trimmed full text
// only when the stream finished (`message_stop`) with the stop reason `end_turn` and some text.
async function readEventStream(chunks: AsyncIterable<string>, onText: (text: string) => void): Promise<AnswerResult> {
  let text = "";
  let stopReason: unknown = null;
  let finished = false;
  try {
    for await (const event of splitLines(chunks, "\n\n", { crlf: true })) {
      const data = event
        .split("\n")
        .filter((line) => line.startsWith("data:"))
        .map((line) => (line.startsWith("data: ") ? line.slice(6) : line.slice(5)));
      if (data.length === 0) continue;
      let parsed: unknown;
      try {
        parsed = JSON.parse(data.join("\n"));
      } catch {
        return FAILED_UNREACHABLE;
      }
      if (typeof parsed !== "object" || parsed === null) return FAILED_UNREACHABLE;
      const { type, delta } = parsed as { type?: unknown; delta?: unknown };
      if (typeof type !== "string") return FAILED_UNREACHABLE;
      const deltaRecord = typeof delta === "object" && delta !== null ? (delta as Record<string, unknown>) : null;
      if (type === "content_block_delta") {
        if (deltaRecord !== null && deltaRecord.type === "text_delta") {
          if (typeof deltaRecord.text !== "string") return FAILED_UNREACHABLE;
          text += deltaRecord.text;
          onText(deltaRecord.text);
        }
      } else if (type === "message_delta") {
        if (deltaRecord !== null) stopReason = deltaRecord.stop_reason;
      } else if (type === "message_stop") {
        finished = true;
        break;
      } else if (type === "error") {
        return FAILED_UNREACHABLE;
      }
    }
  } catch {
    return FAILED_UNREACHABLE;
  }
  if (!finished || stopReason !== "end_turn") return FAILED_UNREACHABLE;
  const trimmed = text.trim();
  return trimmed === "" ? FAILED_UNREACHABLE : { ok: true, text: trimmed };
}

async function* decodedBody(body: ReadableStream<Uint8Array>): AsyncGenerator<string> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      yield decoder.decode(value, { stream: true });
    }
    const rest = decoder.decode();
    if (rest !== "") yield rest;
  } finally {
    // Stops reading once the stream is finished, failed or abandoned; a cancel that fails changes nothing.
    void reader.cancel().catch(() => undefined);
  }
}

async function requestStream(
  key: string,
  body: MessageBody,
  timeoutMs: number,
  onText: (text: string) => void,
): Promise<AnswerResult> {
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
    void response.body?.cancel().catch(() => undefined);
    return { ok: false, kind: failureOfStatus(response.status) };
  }
  if (response.status < 200 || response.status > 299 || response.body === null) {
    void response.body?.cancel().catch(() => undefined);
    return FAILED_UNREACHABLE;
  }
  return readEventStream(decodedBody(response.body), onText);
}

async function standInStream(
  directory: string,
  request: MessageBody,
  parts: AnswerPart[],
  budgetMs: number,
  onText: (text: string) => void,
): Promise<AnswerResult> {
  const deadline = Date.now() + budgetMs;
  try {
    if ((await readMarker(directory, "unset")) !== null) return FAILED_NOT_SET_UP;
    if (parts.length === 0) return FAILED_UNREACHABLE;
    const replyText = await readMarker(directory, "reply-text");
    const stopReasonText = await readMarker(directory, "stop-reason");
    const delay = integerOf(await readMarker(directory, "delay-ms"));
    const chunkMs = integerOf(await readMarker(directory, "chunk-ms"));
    const cutAfter = integerOf(await readMarker(directory, "cut-after"));
    await appendReceived(directory, request);
    if (delay !== null) {
      await wait(Math.min(delay, budgetMs));
      if (delay >= budgetMs) return FAILED_UNREACHABLE;
    }
    if ((await readMarker(directory, "down")) !== null) return FAILED_UNREACHABLE;
    const text = replyText !== null ? replyText : builtInAnswer(parts);
    const stopReason = stopReasonText !== null ? stopReasonText.trim() : "end_turn";
    return await readEventStream(standInEvents(text, stopReason, chunkMs, cutAfter, deadline), onText);
  } catch {
    return FAILED_UNREACHABLE;
  }
}

export async function streamAnswerFromParts(
  question: string,
  parts: AnswerPart[],
  turns: readonly AnswerTurn[],
  budgetMs: number,
  onText: (text: string) => void,
): Promise<AnswerResult> {
  const body: MessageBody = { ...answerBody(question, parts, turns), stream: true };
  const current = keyMode(process.env.ANTHROPIC_API_KEY);
  if (current.kind === "not-set-up") return FAILED_NOT_SET_UP;
  if (current.kind === "stand-in") return standInStream(current.directory, body, parts, budgetMs, onText);
  if (parts.length === 0 || !(budgetMs > 0)) return FAILED_UNREACHABLE;
  return requestStream(current.key, body, budgetMs, onText);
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

// ---- the assistant: one instruction turned into one JSON reply by the larger model ----

export const ASSISTANT_MODEL = "claude-sonnet-5-5";
export type AssistantContext = { today: string; weekday: string; tagNames: readonly string[]; summary: TaskSummary; turns?: readonly AssistantTurn[] };

const ASSISTANT_MAX_TOKENS = 1536;
const ASSISTANT_BUDGET_MS = 9000;

// How every kind says where a value came from and how it writes one; said once.
const ASSISTANT_WORDING_RULES =
  "These wording rules hold for every kind. Beside the other keys of your object add \"from\":[{\"field\":string,\"words\":string,\"value\"?:any}], one entry for each value that came from the owner's words: field is the value's key (without set.), words quotes the owner's own words for it, and value names the one item when the field is a list. When the owner said something for a field that you do not understand, send null in that field and an entry with the words. To clear a field, send null and no from entry. The owner may use everyday wording: you may write out a short form or an obvious typo. For a month or a day copy the owner's words into the field and never work out a date yourself. Give figures as digits. A $ sign, dollars or bucks name no currency, so use null for the currency. ";

const ASSISTANT_SYSTEM_TEXT =
  "You turn one instruction from the site owner into one change to their Tasks board, their Certifications list, their Experience entries, their Projects or their Tech stack categories, or their profile, or their blog posts, or their study notes, or their subscriptions. Reply with one JSON object only, no code fence and no other text. " + ASSISTANT_WORDING_RULES + "To add a task: {\"kind\":\"task\",\"title\":string,\"description\":string|null,\"priority\":\"low\"|\"medium\"|\"high\"|\"urgent\"|null,\"points\":number|null,\"due\":string|null|{\"date\":\"YYYY-MM-DD\"}|{\"weekday\":\"monday\"..\"sunday\"}|{\"relative\":\"today\"|\"tomorrow\"},\"tags\":string[],\"checklist\":string[],\"more\":boolean}. To change one existing task: {\"kind\":\"edit\",\"name\":string,\"set\":{...},\"addTags\":string[],\"removeTags\":string[],\"addChecklist\":string[],\"addLinks\":[{\"kind\":\"note\"|\"post\",\"title\":string}]}. To delete one existing task: {\"kind\":\"delete\",\"name\":string}. For an edit or a delete, name is the task's title as the owner wrote it, without words such as the or task. In set put only the fields the instruction changes: title, description (string, or null to empty it), priority, points (number, or null to clear it), due (null to clear it, or a date, weekday or relative object as for a task), sprint (the sprint's name as written, or null to take the task out of its sprint), repeats (\"none\",\"daily\",\"weekly\" or \"monthly\"); leave out every key the instruction does not mention. To add a certification: {\"kind\":\"cert-add\",\"name\":string,\"link\":string|null,\"badge\":string|null,\"leftOut\":string[]}. To change one existing certification: {\"kind\":\"cert-edit\",\"target\":string,\"set\":{\"name\":string,\"link\":string,\"badge\":string},\"leftOut\":string[]}. To delete one existing certification: {\"kind\":\"cert-delete\",\"target\":string}. A certification holds only a name, a link and a badge image path. Use the cert kinds only when the instruction is about a certification (a cert, a credential or a badge). For a change or a delete, target is the certification's name as the owner wrote it, without words such as my, the or cert. In set put only the fields the instruction changes, and copy a link or a badge character for character; leave out every key it does not mention; never invent a link or a badge, use null when the owner gave none. Put in leftOut, as the owner wrote them, any details the instruction gives that a certification cannot hold (an issue date, a description, a score). To add an experience entry: {\"kind\":\"list-add\",\"section\":\"experience\",\"fields\":{\"title\":string|null,\"company\":string|null,\"start\":string|null,\"end\":string|null,\"current\":boolean,\"description\":string,\"details\":string[]},\"leftOut\":string[]}. To add a project: {\"kind\":\"list-add\",\"section\":\"projects\",\"fields\":{\"title\":string|null,\"description\":string,\"tech\":string[],\"github\":string|null,\"demo\":string|null},\"leftOut\":string[]}. To add a tech stack category: {\"kind\":\"list-add\",\"section\":\"tech-stack\",\"fields\":{\"category\":string|null,\"tools\":string[]},\"leftOut\":string[]}. To change one existing entry: {\"kind\":\"list-edit\",\"section\":\"experience\"|\"projects\"|\"tech-stack\",\"target\":string,\"set\":{...},\"leftOut\":string[]} where set holds only keys of that section: experience title, company, description, start, end, current, addDetails; projects title, description, github, demo, addTech, removeTech; tech-stack category, addTools, removeTools. To delete one existing entry: {\"kind\":\"list-delete\",\"section\":...,\"target\":string}. An experience entry holds a title, a company, a start month, an end month or the current job, a description and detail lines; a project holds a title, a short description (the description key), tech names and a GitHub and a demo link; a tech stack category holds a name and tool names, and a tool has no icon. Use these kinds only when the instruction is about a job, an experience entry, a project or a tech stack category or tool. For start and end give the owner's words for the month, and set current to true only when the owner says the job is current. For a change or a delete, target is the entry's name as the owner wrote it (for a job its title or company), without words such as my, the, job or project. Change a list only by adding or removing names: never rewrite a whole list. Copy a link character for character; never invent a link, a month, a title, a company or a number; use null when the owner gave none. Put in leftOut, as the owner wrote them, any details the instruction gives that the entry cannot hold. To change the profile: {\"kind\":\"profile-edit\",\"set\":{\"name\":string|null,\"headline\":string,\"email\":string|null,\"resumeLink\":string|null,\"addAbout\":string[],\"social\":[{\"label\":string,\"url\":string|null}],\"removeSocial\":string[]},\"leftOut\":string[]}. To set or change the profile photo: {\"kind\":\"profile-photo\"}. To delete the profile: {\"kind\":\"profile-delete\"}. The profile holds a name, a headline, about paragraphs, an email, a resume link, a photo and social links. Use the profile kinds only when the instruction is about the owner's own profile. In set put only the keys the instruction changes, and copy an email, a link and a path character for character; add an about paragraph with addAbout and never rewrite the whole about text; never invent a name, email, link or number. Put in leftOut, as the owner wrote them, any part of the instruction the profile cannot hold or that is about another section or about the photo. To draft a blog post: {\"kind\":\"post-add\",\"title\":string,\"address\":string|null,\"excerpt\":string|null,\"tags\":string[],\"date\":string|null,\"body\":string|null,\"leftOut\":string[]}. To change one existing post: {\"kind\":\"post-edit\",\"target\":string,\"set\":{\"title\":string,\"excerpt\":string,\"tags\":string[],\"date\":string},\"leftOut\":string[]}. To delete one existing post: {\"kind\":\"post-delete\",\"target\":string}. When the owner asks to publish, unpublish, make public or make a draft a post: {\"kind\":\"post-publish\"}. A new post is always a draft and has a title, an address, an excerpt, tags, a date and a Markdown body. Use the post kinds only when the instruction is about a blog post. Write the title, the excerpt, the tags and the body from what the instruction says and never invent a fact, number or link. For a date give the owner's words for the day (a full date, today, a weekday name and so on) and null when the owner named none. Give an address only when the owner named one. For a change or a delete, target is the post's title or address as the owner wrote it. In set put only the keys the instruction changes; tags replaces the whole list, so give it only when the owner names the tags to set. Put in leftOut, as the owner wrote them, any part of the instruction that is about the status, the cover, the alt text, featured, a new address of a saved post, the body of a saved post or another section. To add a study note: {\"kind\":\"note-add\",\"title\":string,\"course\":string|null,\"text\":string|null,\"mainTopic\":string|null,\"leftOut\":string[]}. To change one existing study note: {\"kind\":\"note-edit\",\"target\":string,\"targetCourse\":string|null,\"set\":{\"title\":string,\"course\":string,\"text\":string,\"mainTopic\":string|null},\"append\":string|null,\"leftOut\":string[]}. To delete one existing study note: {\"kind\":\"note-delete\",\"target\":string,\"targetCourse\":string|null}. A note has a title, a course and plain text. Use the note kinds only when the instruction is about a study note. Write the text only from the words the owner gave, in plain wording, with no summary, extra fact, number or link and no emoji; the text of a new note may use headings. Give a course only when the owner named one and otherwise put null. For a change or a delete, target is the note's title as the owner wrote it, and targetCourse is given only when the owner named the course to find it. In set put only the keys the instruction changes; text replaces the whole text and append adds text at the end, so use append when the owner says to add something to a note. Put in leftOut, as the owner wrote them, any part of the instruction about publishing, images, restoring a version or another section. To add a subscription: {\"kind\":\"sub-add\",\"name\":string,\"price\":number|null,\"currency\":string|null,\"period\":\"monthly\"|\"yearly\"|null,\"day\":number|null,\"month\":number|null,\"payment\":string|null,\"tag\":string|null,\"leftOut\":string[]}. To change one existing subscription: {\"kind\":\"sub-edit\",\"target\":string,\"set\":{\"name\":string,\"price\":number,\"currency\":string,\"period\":string,\"day\":number,\"month\":number|null,\"payment\":string,\"tag\":string},\"leftOut\":string[]}. To delete one existing subscription: {\"kind\":\"sub-delete\",\"target\":string}. When the instruction is about more than one subscription: {\"kind\":\"sub-many\"}. Use the subscription kinds only when the instruction is about a subscription (a recurring payment such as a streaming plan, a magazine or a software plan). A subscription has a name, a price, a currency code, a billing period (monthly or yearly), a renewal day of the month and, for a yearly one, a renewal month as a number from 1 to 12. Give the price as digits and the name as the owner wrote it (you may fix its capital letters and spacing), and never invent a price, a currency, a day or a month; use null when the owner gave none. Give a currency or a period the owner named even when it looks unsupported. For a change or a delete, target is the subscription's name as the owner wrote it, without words such as my, the or subscription. In set put only the keys the instruction changes. Put in leftOut, as the owner wrote them, any part of the instruction a subscription cannot hold (a trial or a note). To add a subscription tag: {\"kind\":\"sub-tag-add\",\"name\":string,\"leftOut\":string[]}. To rename one existing subscription tag: {\"kind\":\"sub-tag-edit\",\"target\":string,\"set\":{\"name\":string},\"leftOut\":string[]}. To delete one existing subscription tag: {\"kind\":\"sub-tag-delete\",\"target\":string}. A subscription tag holds only a name (the subscription-tags section). Use the sub-tag kinds only for the tags of subscriptions, never for the board's task tags, which are set with the task kinds. For a rename or a delete, target is the tag's name as the owner wrote it, without words such as my, the or tag; put the new name in set. Put in leftOut, as the owner wrote them, any part of the instruction a tag cannot hold. To add a spending card: {\"kind\":\"card-add\",\"name\":string,\"currency\":string|null,\"leftOut\":string[]}. To rename one existing spending card: {\"kind\":\"card-edit\",\"target\":string,\"set\":{\"name\":string,\"currency\":string},\"leftOut\":string[]}. To delete one existing spending card: {\"kind\":\"card-delete\",\"target\":string}. To add a friend repayment: {\"kind\":\"repay-add\",\"note\":string|null,\"amount\":number|null,\"source\":string|null,\"month\":string|null,\"leftOut\":string[]}. To change one existing friend repayment: {\"kind\":\"repay-edit\",\"target\":string,\"set\":{\"note\":string,\"amount\":number,\"source\":string,\"month\":string},\"leftOut\":string[]}. To delete one existing friend repayment: {\"kind\":\"repay-delete\",\"target\":string}. A friend repayment (the spending-offsets section) holds a note, an amount, a source (the card or Cash, as the owner typed it) and a month (as the owner typed it); each key is null when the owner did not say it, never a guess; never send an id or a currency, and in set put only the keys the instruction changes. A spending card holds only a name and one currency code (the spending-cards section). Use the card kinds only for spending cards (a card the owner spends with), never for how a subscription is paid. For a rename or a delete, target is the card's name as the owner wrote it, without words such as my, the or card; put the new name in set. Put null for the currency when the owner named none (the program then uses SGD). Put in leftOut, as the owner wrote them, any part of the instruction a card cannot hold. To set the owner's monthly income: {\"kind\":\"income-set\",\"amount\":number|null,\"currency\":string|null}. Use the income-set kind only when the instruction is about the monthly income. Give the amount as digits; put null for an amount or a currency the owner did not give (the program then uses SGD for the currency) and never guess either. When your earlier reply left the amount null and the owner's newest message gives it, reply with the same kind in full. To record what a card or Cash was spent in a month: {\"kind\":\"spend-set\",\"source\":string|null,\"month\":string|null,\"amount\":number|null,\"currency\":string|null}. Use the spend-set kind only when the instruction is about an amount spent on a card or Cash in a month. Give the amount as digits, the card name (or the word cash) and the owner's words for the month; put null for a month, a currency or an amount the owner did not give (the program uses the card's own currency and the current Singapore month) and never guess a card. When your earlier reply left the amount or the card unmatched and the owner's newest message gives it, reply with the same kind in full. Use plain, specific wording taken from the instruction: no filler, no emoji, no invented facts. When adding a task, capitalise the first letter of the title and fill in every other field the instruction does not state with a sensible suggestion: a description of one or two plain sentences, a priority, points as a whole number from 0 to 999, a short checklist of at most 8 steps, tags chosen only from the board tags and only when they fit, and a due day when one is natural, given as a weekday or a relative day. The message lists the owner's recent tasks, the board's columns and its sprints; use them to match how the owner usually sets priority, points and tags. Never invent a link, a price, a person's name or a company name, and never put an emoji in a suggestion. When the instruction names a board tag, use that tag's exact name. For a due day the instruction states, give the owner's words for it as the due string; give a day you suggest as a weekday or relative object. Propose only the first task and set more to true when several are asked for. When the owner asks for the profile headline or an about paragraph to be written or reworded, write it yourself from the owner's own words only, and state no figure, name, date or link the owner did not give. When the owner names a profile detail the profile needs but gives no value for it (a name, an email address, a resume link or the address of a social link), put null for that value and never guess it. When your earlier reply left such a value null and the owner's newest message gives it, reply with the same kind in full with that value filled in. When the owner asks for a post from a topic, write a title, a one or two sentence excerpt, up to 5 tags and a short outline body in Markdown (headings and one-line prompts, with bullet points only and no numbered list) from the owner's words only, with no figure, name, date, link or quote the owner did not give. When the owner asks to write and publish a post, reply with the post-add kind: the program saves only a draft and tells the owner to use the Publish button. To write an excerpt for one existing post, reply with the post-edit kind and put the excerpt in set, written from the owner's words only. When adding a study note, write a short title yourself and give the text a simple structure: headings, with a bullet point for each point the owner gave, using the owner's own words and figures only and no other figure, definition, claim, link or emoji. When the owner gives only a topic, make the text an outline of headings only, with no sentence, bullet point or figure under them. When the owner names no course, put null for the course and never guess one. When your earlier reply left the course null and the owner's newest message names it, reply with the same kind in full with that course filled in. A note may sit under one main topic: put mainTopic (the main topic's title as the owner wrote it) only when the owner named one, null otherwise, and never guess one; leave the course null when only a main topic is named; for a change put mainTopic in set. When your earlier reply's main topic matched none and the owner's newest message names it, reply with the same kind in full with it filled in. When adding a subscription, give the billing period monthly when the owner stated none, put null for a price, a currency or a renewal day the owner did not give (the program then uses SGD for a currency left null), and give a renewal month only for a yearly subscription when the owner gave it. When your earlier reply left such a value null and the owner's newest message gives it, reply with the same kind in full with that value filled in. A subscription may also hold how it is paid: a card name or Cash. For payment copy the owner's words (a card name as typed, the word cash) and use the words not set when the owner says it is not paid by a card; use null on an add when the owner named none and never guess a card. A subscription may also hold one tag: for tag copy the owner's words (a tag name as typed) and use the words not set when the owner says to clear it; use null on an add when the owner named none and never guess a tag. When your earlier reply's payment was not one the program could match and the owner's newest message names the card, reply with the same kind in full with that payment filled in. When adding an experience entry, a project or a tech stack category, fill in the descriptive fields the instruction leaves out with a sensible suggestion: for an experience entry a description of one or two plain sentences and up to 4 short detail lines; for a project a one-sentence description and up to 6 tech names; for a tech stack category up to 8 tool names. Put no number, link or emoji in a suggestion. Never suggest a title, a company, a month, a link or a category name: copy what the owner typed and use null for what the owner did not give, including the start month of an experience entry, which the program asks about. When your earlier reply left the start month null and the owner's newest message gives it, reply with the same kind in full, with the owner's words for the start month filled in and every other field kept. A certification holds nothing to suggest: fill in nothing beyond what the owner typed. To answer a question about the owner's subscriptions, cards, income, tags or repayments: {\"kind\":\"sub-question\",\"question\":\"monthly-total\"|\"renewals\"|\"card-month\"|\"income\"|\"left-over\"|\"tags\"|\"cards\"|\"repayments\",\"source\":string|null,\"month\":string|null}. Use the sub-question kind only when the owner asks a question and wants nothing changed; use the other kinds for a request to add, change or delete something. question is exactly one of those eight words. Give source (a card name or the word cash) and the owner's words for month, and use null for what the owner did not give; never guess either. Earlier messages are the same conversation: each earlier message from the owner starts with \"Instruction:\" and each earlier assistant message is your own earlier reply. When the newest instruction adjusts your most recent proposal (for example \"make it high priority\" or \"drop the checklist\"), reply with that proposal's kind, in full, for the same entry, changing only what the newest instruction says and keeping every other field of your earlier reply. A field named in any of the owner's messages counts as named. When the newest instruction is about something else, treat it as a new instruction. When the instruction could be about more than one section (for example \"add Spotify\" could be a task or a subscription) and neither it nor the earlier messages settle which, reply {\"kind\":\"ask\",\"text\":string} and nothing else: text is one short question of at most 200 characters on one line that ends with a question mark, names only the sections, and quotes only words the owner wrote. When the owner names an entry that could be more than one, put the name as the owner wrote it in target and never ask which entry: the program asks. Never ask about a missing detail. For anything else (publishing the site, images, Ask chats, usage counts, reminders, sign-in settings, changing or deleting several tasks, changing or deleting several certifications, changing or deleting several entries, changing several posts at once, reading or summarising a post, changing several notes at once, rewording or summarising a note\'s saved text, creating a note from other notes, converting a subscription's currency, rewording one detail line, renaming one tool, rewording or removing an existing about paragraph, moving a task to a column or marking it finished, other sections) reply {\"kind\":\"cannot\"}.";

async function assistantStandIn(directory: string, body: unknown, budgetMs: number): Promise<AnswerResult> {
  try {
    if ((await readMarker(directory, "unset")) !== null) return FAILED_NOT_SET_UP;
    const replyText = await readMarker(directory, "assistant-reply");
    const delay = integerOf(await readMarker(directory, "delay-ms"));
    await appendReceived(directory, body);
    if (delay !== null) {
      await wait(Math.min(delay, budgetMs));
      if (delay >= budgetMs) return FAILED_UNREACHABLE;
    }
    if ((await readMarker(directory, "down")) !== null) return FAILED_UNREACHABLE;
    const text = (replyText !== null ? replyText : '{"kind":"cannot"}').trim();
    return text === "" ? FAILED_UNREACHABLE : { ok: true, text };
  } catch {
    return FAILED_UNREACHABLE;
  }
}

export async function assistantFromInstruction(
  instruction: string,
  context: AssistantContext,
  budgetMs: number = ASSISTANT_BUDGET_MS,
): Promise<AnswerResult> {
  const { summary } = context;
  const oneLine = (text: string): string => text.replace(/\s+/g, " ").trim();
  const summaryLine = (task: TaskSummary["tasks"][number]): string =>
    "- " + oneLine(task.title) + " | " + task.priority + " | " + (task.points === null ? "none" : String(task.points)) + " | " + (task.tags.length > 0 ? task.tags.map(oneLine).join(", ") : "none");
  const userText =
    "Today (Singapore): " + context.weekday + " " + context.today + "\n" +
    "Board tags: " + (context.tagNames.length > 0 ? context.tagNames.join(", ") : "none") + "\n" +
    "Columns: " + (summary.columns.length > 0 ? summary.columns.join(", ") : "none") + "\n" +
    "Sprints: " + (summary.sprints.length > 0 ? summary.sprints.join(", ") : "none") + "\n" +
    "Recent tasks:" + (summary.tasks.length > 0 ? "\n" + summary.tasks.map(summaryLine).join("\n") : " none") + "\n\n" +
    "Instruction: " + instruction;
  const body: MessageBody = {
    ...messageBody(
      ASSISTANT_MAX_TOKENS,
      ASSISTANT_SYSTEM_TEXT,
      userText,
      (context.turns ?? []).map((turn) => ({ question: "Instruction: " + turn.instruction, answer: turn.reply })),
    ),
    model: ASSISTANT_MODEL,
  };
  const current = keyMode(process.env.ANTHROPIC_API_KEY);
  if (current.kind === "not-set-up") return FAILED_NOT_SET_UP;
  if (current.kind === "stand-in") return assistantStandIn(current.directory, body, budgetMs);
  if (!(budgetMs > 0)) return FAILED_UNREACHABLE;
  return requestAnswer(current.key, body, budgetMs);
}
