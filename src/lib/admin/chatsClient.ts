import {
  CHAT_SOURCE_LIMIT,
  ChatNotFoundError,
  checkSavedTurn,
  type ChatSummary,
  type SavedChat,
  type SavedTurn,
  type ShownTurn,
} from "@/lib/admin/chats";
import { hasOnlyKeys, isObject, requestFailure } from "@/lib/admin/wire";

export type ChatsStore = {
  list(): Promise<ChatSummary[]>;
  get(id: string): Promise<SavedChat>;
  save(chatId: string | null, turn: SavedTurn): Promise<string>;
  remove(id: string): Promise<void>;
};

const DEFAULT_URL = "/api/admin/study-notes/chats/";
const TIMEOUT_MS = 10000;

async function send(url: string, method: string, body?: unknown): Promise<Response> {
  const init: RequestInit = { method, cache: "no-store", signal: AbortSignal.timeout(TIMEOUT_MS) };
  if (body !== undefined) {
    init.headers = { "content-type": "application/json" };
    init.body = JSON.stringify(body);
  }
  try {
    return await fetch(url, init);
  } catch {
    throw requestFailure();
  }
}

async function readJson(response: Response): Promise<unknown> {
  try {
    return (await response.json()) as unknown;
  } catch {
    throw requestFailure();
  }
}

function readSummary(value: unknown): ChatSummary {
  if (!isObject(value) || !hasOnlyKeys(value, ["id", "title"])) throw requestFailure();
  if (typeof value.id !== "string" || typeof value.title !== "string") throw requestFailure();
  return { id: value.id, title: value.title };
}

function readShownTurn(value: unknown): ShownTurn {
  if (!isObject(value)) throw requestFailure();
  const flags: boolean[] = [];
  let plain: unknown = value;
  if (value.status === "answered") {
    if (!Array.isArray(value.sources) || value.sources.length > CHAT_SOURCE_LIMIT) throw requestFailure();
    const sources: unknown[] = [];
    for (const item of value.sources as unknown[]) {
      if (!isObject(item) || typeof item.available !== "boolean") throw requestFailure();
      flags.push(item.available);
      const rest: Record<string, unknown> = { ...item };
      delete rest.available;
      sources.push(rest);
    }
    plain = { ...value, sources };
  }
  const turn = checkSavedTurn(plain);
  if (turn === null) throw requestFailure();
  if (turn.status === "not-covered") return turn;
  return { ...turn, sources: turn.sources.map((source, index) => ({ ...source, available: flags[index] })) };
}

export function createHttpChatsStore(url: string = DEFAULT_URL): ChatsStore {
  return {
    async list() {
      const response = await send(url, "GET");
      if (response.status !== 200) throw requestFailure();
      const body = await readJson(response);
      if (!isObject(body) || !hasOnlyKeys(body, ["chats"]) || !Array.isArray(body.chats)) throw requestFailure();
      return (body.chats as unknown[]).map(readSummary);
    },
    async get(id) {
      const response = await send(url + "?id=" + encodeURIComponent(id), "GET");
      if (response.status === 404) throw new ChatNotFoundError();
      if (response.status !== 200) throw requestFailure();
      const body = await readJson(response);
      if (!isObject(body) || !hasOnlyKeys(body, ["chat"]) || !isObject(body.chat)) throw requestFailure();
      const chat = body.chat;
      if (!hasOnlyKeys(chat, ["id", "title", "turns"])) throw requestFailure();
      if (typeof chat.id !== "string" || typeof chat.title !== "string" || !Array.isArray(chat.turns)) {
        throw requestFailure();
      }
      return { id: chat.id, title: chat.title, turns: (chat.turns as unknown[]).map(readShownTurn) };
    },
    async save(chatId, turn) {
      const response = await send(url, "POST", chatId === null ? { turn } : { chatId, turn });
      if (response.status === 404) throw new ChatNotFoundError();
      if (response.status !== 200) throw requestFailure();
      const body = await readJson(response);
      if (!isObject(body) || !hasOnlyKeys(body, ["id"]) || typeof body.id !== "string") throw requestFailure();
      return body.id;
    },
    async remove(id) {
      const response = await send(url + "?id=" + encodeURIComponent(id), "DELETE");
      if (response.status === 404) return;
      if (response.status !== 200) throw requestFailure();
    },
  };
}
