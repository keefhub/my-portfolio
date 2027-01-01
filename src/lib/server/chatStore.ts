import "server-only";
import { randomUUID } from "node:crypto";
import { ASK_TURN_CAP, isPostSource, isTaskSource, type AskTurn } from "@/lib/admin/ask";
import {
  checkChatId,
  checkSavedTurn,
  chatTitleOf,
  turnOfSaved,
  type ChatSummary,
  type SavedChat,
  type SavedTurn,
  type ShownTurn,
} from "@/lib/admin/chats";
import { hasOnlyKeys, isObject } from "@/lib/admin/wire";
import {
  CHAT_APPEND_SQL,
  CHAT_CREATE_SQL,
  CHAT_DELETE_SQL,
  CHAT_LIST_SQL,
  CHAT_READ_ONE_SQL,
  CHAT_TURNS_SQL,
} from "@/lib/server/chatSql";
import { clientFor, readPostRecords, runChats, standInWriteQueue } from "@/lib/server/database";
import { readNoteSummaries } from "@/lib/server/noteDatabase";
import { readTaskIds } from "@/lib/server/taskSearchDatabase";
import { readStandInList, writeStandInList } from "@/lib/server/standin";

// The owner's saved Ask chats: list, open, save a finished turn, delete. Talks only to the database.

export type ChatService = {
  list(): Promise<ChatSummary[]>;
  get(id: unknown): Promise<SavedChat | "invalid" | "not-found">;
  save(body: unknown): Promise<{ id: string } | "invalid" | "not-found">;
  remove(id: unknown): Promise<"deleted" | "invalid" | "not-found">;
  recentTurns(id: string): Promise<AskTurn[] | "not-found">;
};

const CHATS_KEY = "ask_chats";

type StandInChat = { id: string; title: string; createdAt: string; turns: unknown[] };

function asStandInChat(value: unknown): StandInChat | null {
  if (!isObject(value)) return null;
  const { id, title, createdAt, turns } = value;
  if (typeof id !== "string" || typeof title !== "string" || typeof createdAt !== "string") return null;
  if (!Array.isArray(turns)) return null;
  return { id, title, createdAt, turns };
}

function chatTime(value: string): number {
  const time = Date.parse(value);
  return Number.isFinite(time) ? time : 0;
}

const serialiseChatWrite = standInWriteQueue();

type ChatHead = { id: string; title: string };

// The stored chat and all its raw stored turns, oldest first.
async function readChat(id: string): Promise<{ head: ChatHead; turns: unknown[] } | null> {
  return runChats("read", async (setting, path) => {
    if (path !== null) {
      for (const element of await readStandInList(path, CHATS_KEY)) {
        const chat = asStandInChat(element);
        if (chat === null || chat.id !== id) continue;
        return { head: { id: chat.id, title: chat.title }, turns: chat.turns };
      }
      return null;
    }
    const sql = clientFor(setting);
    const heads = await sql.unsafe<ChatHead[]>(CHAT_READ_ONE_SQL, [id]);
    if (heads.length === 0) return null;
    const rows = await sql.unsafe<{ turn: unknown }[]>(CHAT_TURNS_SQL, [id]);
    return { head: { id: heads[0].id, title: heads[0].title }, turns: rows.map((row) => row.turn) };
  });
}

function validTurns(stored: unknown[]): SavedTurn[] {
  const turns: SavedTurn[] = [];
  for (const item of stored) {
    const turn = checkSavedTurn(item);
    if (turn !== null) turns.push(turn);
  }
  return turns;
}

async function shownTurns(turns: SavedTurn[]): Promise<ShownTurn[]> {
  let hasNote = false;
  let hasPost = false;
  let hasTask = false;
  for (const turn of turns) {
    if (turn.status !== "answered") continue;
    for (const source of turn.sources) {
      if (isTaskSource(source)) hasTask = true;
      else if (isPostSource(source)) hasPost = true;
      else hasNote = true;
    }
  }
  const [noteIds, postSlugs, taskIds] = await Promise.all([
    hasNote ? readNoteSummaries().then((notes) => new Set(notes.map((note) => note.id))) : new Set<string>(),
    hasPost ? readPostRecords(false).then((posts) => new Set(posts.map((post) => post.slug))) : new Set<string>(),
    hasTask ? readTaskIds().then((ids) => new Set(ids)) : new Set<string>(),
  ]);
  return turns.map((turn): ShownTurn => {
    if (turn.status !== "answered") return turn;
    return {
      ...turn,
      sources: turn.sources.map((source) => ({
        ...source,
        available: isTaskSource(source)
          ? taskIds.has(source.id)
          : isPostSource(source)
            ? postSlugs.has(source.id)
            : noteIds.has(source.id),
      })),
    };
  });
}

// One serialised read-modify-write of the stand-in chat list: `change` gets the stored list and returns the list to
// write back and the answer, or null to write nothing.
function changeStandIn<T>(
  path: string,
  change: (stored: unknown[]) => { next: unknown[]; result: T } | null,
  unchanged: T,
): Promise<T> {
  return serialiseChatWrite(async () => {
    const changed = change(await readStandInList(path, CHATS_KEY));
    if (changed === null) return unchanged;
    await writeStandInList(path, CHATS_KEY, changed.next);
    return changed.result;
  });
}

type CheckedSave = { chatId: string | null; turn: SavedTurn };

function checkSaveBody(body: unknown): CheckedSave | null {
  if (!isObject(body)) return null;
  if (!hasOnlyKeys(body, ["turn"]) && !hasOnlyKeys(body, ["chatId", "turn"])) return null;
  let chatId: string | null = null;
  if (body.chatId !== undefined && body.chatId !== null) {
    chatId = checkChatId(body.chatId);
    if (chatId === null) return null;
  }
  const turn = checkSavedTurn(body.turn);
  if (turn === null) return null;
  return { chatId, turn };
}

async function createChat(turn: SavedTurn): Promise<string> {
  const id = randomUUID();
  const title = chatTitleOf(turn.question);
  await runChats("write", async (setting, path) => {
    if (path !== null) {
      const chat: StandInChat = { id, title, createdAt: new Date().toISOString(), turns: [turn] };
      await changeStandIn(path, (stored) => ({ next: [...stored, chat], result: undefined }), undefined);
      return;
    }
    await clientFor(setting).unsafe(CHAT_CREATE_SQL, [id, title, JSON.stringify(turn)]);
  });
  return id;
}

async function appendTurn(id: string, turn: SavedTurn): Promise<boolean> {
  return runChats("write", async (setting, path) => {
    if (path !== null) {
      return changeStandIn(
        path,
        (stored) => {
          const index = stored.findIndex((element) => asStandInChat(element)?.id === id);
          if (index === -1) return null;
          const next = [...stored];
          next[index] = { ...(stored[index] as Record<string, unknown>), turns: [...(asStandInChat(stored[index])?.turns ?? []), turn] };
          return { next, result: true };
        },
        false,
      );
    }
    const rows = await clientFor(setting).unsafe(CHAT_APPEND_SQL, [id, JSON.stringify(turn)]);
    return rows.length > 0;
  });
}

async function deleteChat(id: string): Promise<boolean> {
  return runChats("write", async (setting, path) => {
    if (path !== null) {
      return changeStandIn(
        path,
        (stored) => {
          const next = stored.filter((element) => asStandInChat(element)?.id !== id);
          return next.length === stored.length ? null : { next, result: true };
        },
        false,
      );
    }
    const rows = await clientFor(setting).unsafe(CHAT_DELETE_SQL, [id]);
    return rows.length > 0;
  });
}

export function createChatService(): ChatService {
  return {
    async list() {
      return runChats("read", async (setting, path) => {
        if (path !== null) {
          const chats: { chat: StandInChat; index: number }[] = [];
          (await readStandInList(path, CHATS_KEY)).forEach((element, index) => {
            const chat = asStandInChat(element);
            if (chat !== null) chats.push({ chat, index });
          });
          return chats
            .sort((a, b) => chatTime(b.chat.createdAt) - chatTime(a.chat.createdAt) || b.index - a.index)
            .map(({ chat }) => ({ id: chat.id, title: chat.title }));
        }
        const rows = await clientFor(setting).unsafe<ChatSummary[]>(CHAT_LIST_SQL);
        return rows.map((row) => ({ id: row.id, title: row.title }));
      });
    },

    async get(id) {
      const chatId = checkChatId(id);
      if (chatId === null) return "invalid";
      const chat = await readChat(chatId);
      if (chat === null) return "not-found";
      const turns = await shownTurns(validTurns(chat.turns));
      return { id: chat.head.id, title: chat.head.title, turns };
    },

    async save(body) {
      const checked = checkSaveBody(body);
      if (checked === null) return "invalid";
      if (checked.chatId === null) return { id: await createChat(checked.turn) };
      return (await appendTurn(checked.chatId, checked.turn)) ? { id: checked.chatId } : "not-found";
    },

    async remove(id) {
      const chatId = checkChatId(id);
      if (chatId === null) return "invalid";
      return (await deleteChat(chatId)) ? "deleted" : "not-found";
    },

    async recentTurns(id) {
      const chatId = checkChatId(id);
      if (chatId === null) return "not-found";
      const chat = await readChat(chatId);
      if (chat === null) return "not-found";
      return validTurns(chat.turns).slice(-ASK_TURN_CAP).map(turnOfSaved);
    },
  };
}
