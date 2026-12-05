import "server-only";
import { createHash } from "node:crypto";
import { appendFile, mkdir, readFile } from "node:fs/promises";
import path from "node:path";
import { standInPath } from "@/lib/server/standin";

// The only file that names the search setting, the provider's address and the model. The format of the request and
// the answer below is written from the model's public interface and is unproven from the build session: the owner's
// real-key check settles it. It writes nothing to the console, so no key, header, input or body can reach a log.

export const EMBEDDING_MODEL = "Qwen/Qwen3-Embedding-8B";
export const EMBEDDING_DIMENSIONS = 1024;

export type EmbedFailure = "not-set-up" | "unreachable" | "refused";
export type EmbedResult = { ok: true; vectors: number[][] } | { ok: false; kind: EmbedFailure };

const ENDPOINT = "https://api.deepinfra.com/v1/openai/embeddings";
const STAND_IN_PREFIX = "stand-in:";
const BATCH_SIZE = 32;
const DEFAULT_BUDGET_MS = 45000;
const REQUEST_TIMEOUT_MS = 15000;
const REBUILD_BUDGET_MS = 40000;
const WRONG_SIZE = 3;

const FAILED_UNREACHABLE: EmbedResult = { ok: false, kind: "unreachable" };
const FAILED_NOT_SET_UP: EmbedResult = { ok: false, kind: "not-set-up" };

function isVector(value: unknown, size: number): value is number[] {
  return (
    Array.isArray(value) && value.length === size && value.every((entry) => typeof entry === "number" && Number.isFinite(entry))
  );
}

// Turns a provider answer into one vector per input, in input order, or null when it is not exactly that.
function readVectors(answer: unknown, count: number): number[][] | null {
  if (typeof answer !== "object" || answer === null) return null;
  const data = (answer as { data?: unknown }).data;
  if (!Array.isArray(data) || data.length !== count) return null;
  const items: { index: unknown; embedding: unknown }[] = [];
  for (const item of data) {
    if (typeof item !== "object" || item === null) return null;
    items.push({ index: (item as { index?: unknown }).index, embedding: (item as { embedding?: unknown }).embedding });
  }
  const indexed = items.filter((item) => item.index !== undefined).length;
  let ordered: unknown[];
  if (indexed === 0) {
    ordered = items.map((item) => item.embedding);
  } else if (indexed === count) {
    const slots: unknown[] = new Array<unknown>(count).fill(undefined);
    const seen = new Set<number>();
    for (const item of items) {
      const index = item.index;
      if (typeof index !== "number" || !Number.isInteger(index) || index < 0 || index >= count || seen.has(index)) {
        return null;
      }
      seen.add(index);
      slots[index] = item.embedding;
    }
    ordered = slots;
  } else {
    return null;
  }
  const vectors: number[][] = [];
  for (const embedding of ordered) {
    if (!isVector(embedding, EMBEDDING_DIMENSIONS)) return null;
    vectors.push(embedding);
  }
  return vectors;
}

function batchesOf(inputs: string[]): string[][] {
  const batches: string[][] = [];
  for (let start = 0; start < inputs.length; start += BATCH_SIZE) batches.push(inputs.slice(start, start + BATCH_SIZE));
  return batches;
}

function failureOfStatus(status: number): EmbedFailure {
  if (status === 401 || status === 403 || status === 429 || status >= 500) return "unreachable";
  return "refused";
}

async function requestBatch(key: string, batch: string[], timeoutMs: number): Promise<EmbedResult> {
  let response: Response;
  try {
    response = await fetch(ENDPOINT, {
      method: "POST",
      headers: { Authorization: "Bearer " + key, "content-type": "application/json" },
      body: JSON.stringify({ model: EMBEDDING_MODEL, input: batch, encoding_format: "float", dimensions: EMBEDDING_DIMENSIONS }),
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
  const vectors = readVectors(answer, batch.length);
  return vectors === null ? FAILED_UNREACHABLE : { ok: true, vectors };
}

// ---- the stand-in used by the test run: `stand-in:` followed by a directory of marker files ----

let receivedQueue: Promise<void> = Promise.resolve();

function appendReceived(directory: string, batch: string[]): Promise<void> {
  const line = JSON.stringify({ input: batch }) + "\n";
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

// 1024 finite numbers (or `size` numbers) that depend only on the text.
function numbersFor(text: string, size: number): number[] {
  const numbers: number[] = [];
  for (let block = 0; numbers.length < size; block += 1) {
    const digest = createHash("sha256")
      .update(block + ":" + text, "utf8")
      .digest();
    for (const byte of digest) {
      if (numbers.length < size) numbers.push(byte / 255 - 0.5);
    }
  }
  return numbers;
}

async function standInBatch(directory: string, batch: string[], timeoutMs: number): Promise<EmbedResult> {
  try {
    if ((await readMarker(directory, "unset")) !== null) return FAILED_NOT_SET_UP;
    const refuseText = await readMarker(directory, "refuse-text");
    const wrongSize = (await readMarker(directory, "wrong-size")) !== null;
    const delay = integerOf(await readMarker(directory, "delay-ms"));
    await appendReceived(directory, batch);
    if (delay !== null) {
      await wait(Math.min(delay, timeoutMs));
      if (delay >= timeoutMs) return FAILED_UNREACHABLE;
    }
    if ((await readMarker(directory, "down")) !== null) return FAILED_UNREACHABLE;
    if (refuseText !== null && refuseText !== "" && batch.some((input) => input.includes(refuseText))) {
      return { ok: false, kind: "refused" };
    }
    const answer = {
      data: batch.map((input, index) => ({
        index,
        embedding: numbersFor(input, wrongSize ? WRONG_SIZE : EMBEDDING_DIMENSIONS),
      })),
    };
    const vectors = readVectors(answer, batch.length);
    return vectors === null ? FAILED_UNREACHABLE : { ok: true, vectors };
  } catch {
    return FAILED_UNREACHABLE;
  }
}

type Mode = { kind: "stand-in"; directory: string } | { kind: "real"; key: string } | { kind: "not-set-up" };

function mode(): Mode {
  const setting = process.env.DEEPINFRA_API_KEY;
  const directory = standInPath(setting);
  if (directory !== null) return { kind: "stand-in", directory };
  if (typeof setting !== "string") return { kind: "not-set-up" };
  const key = setting.trim();
  if (key === "" || key === STAND_IN_PREFIX) return { kind: "not-set-up" };
  return { kind: "real", key };
}

export async function embedTexts(inputs: string[], budgetMs: number = DEFAULT_BUDGET_MS): Promise<EmbedResult> {
  if (inputs.length === 0) return { ok: true, vectors: [] };
  const current = mode();
  if (current.kind === "not-set-up") return FAILED_NOT_SET_UP;
  const deadline = Date.now() + budgetMs;
  const vectors: number[][] = [];
  for (const batch of batchesOf(inputs)) {
    const remaining = deadline - Date.now();
    if (remaining <= 0) return FAILED_UNREACHABLE;
    const timeoutMs = Math.min(REQUEST_TIMEOUT_MS, remaining);
    const result =
      current.kind === "stand-in"
        ? await standInBatch(current.directory, batch, timeoutMs)
        : await requestBatch(current.key, batch, timeoutMs);
    if (!result.ok) return result;
    vectors.push(...result.vectors);
  }
  return { ok: true, vectors };
}

export const QUESTION_INSTRUCTION = "Given a question about the owner's study notes, retrieve the note passages that answer it";

const QUESTION_BUDGET_MS = 2500;

// One vector for a question; the instruction goes in front of the question only, never in front of a note part.
export function embedQuestion(question: string, budgetMs: number = QUESTION_BUDGET_MS): Promise<EmbedResult> {
  return embedTexts(["Instruct: " + QUESTION_INSTRUCTION + "\nQuery:" + question], budgetMs);
}

export async function rebuildBudgetMs(): Promise<number> {
  const directory = standInPath(process.env.DEEPINFRA_API_KEY);
  if (directory === null) return REBUILD_BUDGET_MS;
  try {
    const value = integerOf(await readMarker(directory, "rebuild-budget-ms"));
    return value !== null && value > 0 ? value : REBUILD_BUDGET_MS;
  } catch {
    return REBUILD_BUDGET_MS;
  }
}
