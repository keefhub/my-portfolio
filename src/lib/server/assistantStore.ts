import "server-only";
import { WEEKDAYS, checkInstruction, dayOfWeek, readModelReply } from "@/lib/admin/assistant";
import type { AssistantServerReply } from "@/lib/admin/assistant";
import { editFamily } from "@/lib/admin/assistantEdit";
import type { ReaderContext, ReplyFamily } from "@/lib/admin/assistantFamily";
import { listFamily, type ListReply } from "@/lib/admin/assistantLists";
import { noteFamily, type NoteReply } from "@/lib/admin/assistantNotes";
import { parseModelText } from "@/lib/admin/assistantParse";
import { postFamily, type PostReply } from "@/lib/admin/assistantPosts";
import { profileFamily, type ProfileReply } from "@/lib/admin/assistantProfile";
import { singaporeDay } from "@/lib/admin/singaporeDay";
import { assistantFromInstruction } from "@/lib/server/answer";
import { readBoard, readListEntries, readNoteForAssistant, readNotesForAssistant, readPostsForAssistant, readProfileForAssistant } from "@/lib/server/assistantBoard";
import { createTaskTagService } from "@/lib/server/taskTagStore";
import { createTaskTimeService } from "@/lib/server/taskTimeStore";

// Turns one instruction into a checked proposal or a plain message. It only reads; it writes nothing.

export type AssistantResult = AssistantServerReply | ListReply | ProfileReply | PostReply | NoteReply | { kind: "invalid" } | { kind: "unavailable" };

const WEEKDAY_NAMES = ["Sunday", ...WEEKDAYS.map((name) => name.charAt(0).toUpperCase() + name.slice(1))];

// Each kind the model may send belongs to one family, which reads the records it needs and checks the reply; the table and
// the kinds a cut-off reply is read as both come from what the families declare. A kind no family claims is read as a task.
const families: readonly ReplyFamily<AssistantResult>[] = [listFamily, profileFamily, postFamily, noteFamily, editFamily];
const table = new Map<string, ReplyFamily<AssistantResult>>();
function claim(family: ReplyFamily<AssistantResult>): void {
  for (const kind of family.cutOffKinds) {
    if (!family.kinds.includes(kind)) throw new Error(`The kind ${kind} is read when cut off but not claimed.`);
  }
  for (const kind of family.kinds) {
    if (table.has(kind)) throw new Error(`The kind ${kind} is claimed twice.`);
    table.set(kind, family);
  }
}
families.forEach(claim);
const CUT_OFF_KINDS = families.flatMap((family) => family.cutOffKinds);

function onlyInstruction(body: unknown): unknown {
  if (typeof body !== "object" || body === null || Array.isArray(body)) return undefined;
  const keys = Object.keys(body);
  return keys.length === 1 && "instruction" in body ? body.instruction : undefined;
}

export function createAssistantService(): { propose(body: unknown): Promise<AssistantResult> } {
  const tags = createTaskTagService();
  const time = createTaskTimeService();
  return {
    async propose(body) {
      const instruction = checkInstruction(onlyInstruction(body));
      if (instruction === null) return { kind: "invalid" };
      const [{ tags: board }, { now }] = await Promise.all([tags.list(), time.list()]);
      const tagNames = board.map((tag) => tag.name);
      const today = singaporeDay(new Date(now));
      const weekday = WEEKDAY_NAMES[dayOfWeek(today)];
      const result = await assistantFromInstruction(instruction, { today, weekday, tagNames });
      if (!result.ok) return { kind: "unavailable" };
      const reply = parseModelText(result.text, CUT_OFF_KINDS);
      const context: ReaderContext = {
        today,
        tagNames,
        instruction,
        readListEntries,
        readProfileForAssistant,
        readPostsForAssistant,
        readNotesForAssistant,
        readNoteForAssistant,
        readBoard,
      };
      const family = reply.kind === null ? undefined : table.get(reply.kind);
      return family === undefined ? readModelReply(reply, context) : family.read(reply, context);
    },
  };
}
