import "server-only";
import { WEEKDAYS, checkInstruction, dayOfWeek, readModelReply } from "@/lib/admin/assistant";
import type { AssistantServerReply } from "@/lib/admin/assistant";
import { editKinds, readEditReply } from "@/lib/admin/assistantEdit";
import { listKinds, readListReply, type ListReply } from "@/lib/admin/assistantLists";
import { SUBSCRIPTIONS_MANY, subscriptionsSection } from "@/lib/admin/assistantSectionSubscriptions";
import { noteKinds, readNoteReply, type NoteReply } from "@/lib/admin/assistantNotes";
import { parseModelText, type ModelReply } from "@/lib/admin/assistantParse";
import { postKinds, readPostParsed, type PostReply } from "@/lib/admin/assistantPosts";
import { PROFILE_CUT_OFF_KIND, profileKinds, readProfileReply, type ProfileReply } from "@/lib/admin/assistantProfile";
import { singaporeDay } from "@/lib/admin/singaporeDay";
import { assistantFromInstruction } from "@/lib/server/answer";
import { readBoard, readListEntries, readNoteForAssistant, readNotesForAssistant, readPostsForAssistant, readProfileForAssistant } from "@/lib/server/assistantBoard";
import { createTaskTagService } from "@/lib/server/taskTagStore";
import { createTaskTimeService } from "@/lib/server/taskTimeStore";

// Turns one instruction into a checked proposal or a plain message. It only reads; it writes nothing.

export type AssistantResult = AssistantServerReply | ListReply | ProfileReply | PostReply | NoteReply | { kind: "invalid" } | { kind: "unavailable" };

const WEEKDAY_NAMES = ["Sunday", ...WEEKDAYS.map((name) => name.charAt(0).toUpperCase() + name.slice(1))];

type Context = { today: string; tagNames: string[]; instruction: string };
type Handler = (reply: ModelReply, context: Context) => Promise<AssistantResult> | AssistantResult;

// Each kind the model may send is read by one handler, which reads the records it needs and the matching reader checks the reply.
const handlers = new Map<string, Handler>();
function claim(kinds: readonly string[], handler: Handler): void {
  for (const kind of kinds) {
    if (handlers.has(kind)) throw new Error(`The kind ${kind} is claimed twice.`);
    handlers.set(kind, handler);
  }
}
claim(listKinds, (reply, { instruction }) => readListReply(reply.value, readListEntries, { instruction, kind: reply.kind ?? undefined }));
claim(profileKinds, async (reply, { instruction }) =>
  readProfileReply(reply, reply.kind === "profile-edit" ? await readProfileForAssistant() : null, { instruction }),
);
claim(postKinds, async (reply, { instruction, today }) => {
  const records = reply.kind === "post-edit" || reply.kind === "post-delete" ? await readPostsForAssistant() : [];
  return readPostParsed(reply, records, { instruction, today });
});
claim(noteKinds, async (reply, { instruction }) =>
  readNoteReply(reply.value, await readNotesForAssistant(), { instruction }, readNoteForAssistant),
);
// More than one subscription is asked for one at a time; a reply cut off after its kind is unclear.
claim(["sub-many"], (reply): AssistantResult =>
  reply.value === undefined
    ? { kind: "message", reason: "unclear", text: subscriptionsSection.unclear }
    : { kind: "message", reason: "cannot", text: SUBSCRIPTIONS_MANY },
);
claim(editKinds, (reply, context) => readEditReply(reply.value, readBoard, context));

// The kinds the model names a subscription change with; the list reader reads all of them but "sub-many".
const subscriptionKinds = ["sub-add", "sub-edit", "sub-delete", "sub-many"];

// A reply cut off before its end still belongs to the module its first words name.
const CUT_OFF_KINDS = [PROFILE_CUT_OFF_KIND, ...postKinds, ...noteKinds, ...subscriptionKinds];

function onlyInstruction(body: unknown): unknown {
  if (typeof body !== "object" || body === null || Array.isArray(body)) return undefined;
  const keys = Object.keys(body);
  return keys.length === 1 && keys[0] === "instruction" ? (body as { instruction: unknown }).instruction : undefined;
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
      const context = { today, tagNames, instruction };
      const handler = reply.kind === null ? undefined : handlers.get(reply.kind);
      return handler === undefined ? readModelReply(reply.value, context) : handler(reply, context);
    },
  };
}
