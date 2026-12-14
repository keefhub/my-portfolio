import { checkInstruction } from "./assistant";
import { isObject } from "./wire";

// The wire rules of the assistant's open conversation, shared by the browser and the server. One turn is the owner's words
// and the assistant's own reply text; no stored value ever becomes a turn.
export type AssistantTurn = { instruction: string; reply: string };

export const ASSISTANT_TURN_LIMIT = 10;
export const TURN_MAX_BYTES = 9000;
export const TURN_HEADER = "x-assistant-turn";

export function turnFits(text: string): boolean {
  return new TextEncoder().encode(text).length <= TURN_MAX_BYTES;
}

function exactKeys(value: Record<string, unknown>, keys: readonly string[]): boolean {
  const own = Object.keys(value);
  return own.length === keys.length && keys.every((key) => Object.hasOwn(value, key));
}

function readTurn(value: unknown): AssistantTurn | null {
  if (!isObject(value) || !exactKeys(value, ["instruction", "reply"])) return null;
  const instruction = checkInstruction(value.instruction);
  const reply = value.reply;
  if (instruction === null || typeof reply !== "string" || reply.trim() === "" || !turnFits(reply)) return null;
  return { instruction, reply };
}

export function readAssistantRequest(body: unknown): { instruction: string; turns: AssistantTurn[] } | null {
  if (!isObject(body)) return null;
  const hasTurns = Object.hasOwn(body, "turns");
  if (!exactKeys(body, hasTurns ? ["instruction", "turns"] : ["instruction"])) return null;
  const instruction = checkInstruction(body.instruction);
  if (instruction === null) return null;
  const turns: AssistantTurn[] = [];
  if (hasTurns) {
    const raw = body.turns;
    if (!Array.isArray(raw) || raw.length > ASSISTANT_TURN_LIMIT) return null;
    for (const item of raw) {
      const turn = readTurn(item);
      if (turn === null) return null;
      turns.push(turn);
    }
  }
  return { instruction, turns };
}

// Every earlier owner message and the new one, one per line.
export function ownerWords(request: { instruction: string; turns: readonly AssistantTurn[] }): string {
  return [...request.turns.map((turn) => turn.instruction), request.instruction].join("\n");
}

export function keepTurns(turns: readonly AssistantTurn[], turn: AssistantTurn): AssistantTurn[] {
  return [...turns, turn].slice(-ASSISTANT_TURN_LIMIT);
}

export function encodeTurn(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export function decodeTurn(value: string | null): string | null {
  if (value === null || value === "" || !/^[A-Za-z0-9_-]+$/.test(value)) return null;
  try {
    const base64 = value.replace(/-/g, "+").replace(/_/g, "/");
    const binary = atob(base64 + "=".repeat((4 - (base64.length % 4)) % 4));
    const bytes = Uint8Array.from(binary, (char) => char.charCodeAt(0));
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return null;
  }
}
