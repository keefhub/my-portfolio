import "server-only";
import { appendFile, mkdir, readFile } from "node:fs/promises";
import path from "node:path";
import { standInPath } from "@/lib/server/standin";

// What the two outside-service modules share for the test run's stand-in: a directory of marker files, one received
// log, and the reading of the service's setting. Nothing here names a service or sends anything.

const STAND_IN_PREFIX = "stand-in:";

export type Mode = { kind: "stand-in"; directory: string } | { kind: "real"; key: string } | { kind: "not-set-up" };

// The text of a marker file, or null when the file is absent.
export async function readMarker(directory: string, name: string): Promise<string | null> {
  try {
    return await readFile(path.join(directory, name), "utf8");
  } catch (error) {
    if (typeof error === "object" && error !== null && (error as { code?: unknown }).code === "ENOENT") return null;
    throw error;
  }
}

export function integerOf(text: string | null): number | null {
  if (text === null || !/^\s*\d+\s*$/.test(text)) return null;
  const value = Number(text.trim());
  return Number.isSafeInteger(value) ? value : null;
}

export function wait(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

// Each module calls this once and keeps the function it returns: lines are appended one after another, and a failed
// append never blocks the next one.
export function createReceivedLog(): (directory: string, line: string) => Promise<void> {
  let queue: Promise<void> = Promise.resolve();
  return (directory, line) => {
    const next = queue.then(async () => {
      await mkdir(directory, { recursive: true });
      await appendFile(path.join(directory, "received.jsonl"), line, "utf8");
    });
    queue = next.catch(() => undefined);
    return next;
  };
}

export function failureOfStatus(status: number): "unreachable" | "refused" {
  if (status === 401 || status === 403 || status === 429 || status >= 500) return "unreachable";
  return "refused";
}

export function keyMode(setting: string | undefined): Mode {
  const directory = standInPath(setting);
  if (directory !== null) return { kind: "stand-in", directory };
  if (typeof setting !== "string") return { kind: "not-set-up" };
  const key = setting.trim();
  if (key === "" || key === STAND_IN_PREFIX) return { kind: "not-set-up" };
  return { kind: "real", key };
}
