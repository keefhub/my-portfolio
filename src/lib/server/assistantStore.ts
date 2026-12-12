import "server-only";
import { WEEKDAYS, checkInstruction, dayOfWeek, readModelReply } from "@/lib/admin/assistant";
import type { AssistantServerReply } from "@/lib/admin/assistant";
import { editKind, editNeedsChoices, readEditReply } from "@/lib/admin/assistantEdit";
import { certKind, readCertReply, type CertReply } from "@/lib/admin/assistantCert";
import { listKind, listSection, readListReply, type ListReply } from "@/lib/admin/assistantLists";
import { noteKind, readNoteReply, type NoteReply } from "@/lib/admin/assistantNotes";
import { readSubscriptionReply, subscriptionKind, type SubscriptionReply } from "@/lib/admin/assistantSubscriptions";
import { postKind, readPostReply, type PostReply } from "@/lib/admin/assistantPosts";
import { profileKind, readProfileReply, type ProfileReply } from "@/lib/admin/assistantProfile";
import { singaporeDay } from "@/lib/admin/singaporeDay";
import { assistantFromInstruction } from "@/lib/server/answer";
import { readBoard, readCertifications, readListEntries, readNoteForAssistant, readNotesForAssistant, readPostsForAssistant, readProfileForAssistant, readSubscriptionsForAssistant } from "@/lib/server/assistantBoard";
import { createTaskTagService } from "@/lib/server/taskTagStore";
import { createTaskTimeService } from "@/lib/server/taskTimeStore";

// Turns one instruction into a checked proposal or a plain message. It only reads; it writes nothing.

export type AssistantResult = AssistantServerReply | CertReply | ListReply | ProfileReply | PostReply | NoteReply | SubscriptionReply | { kind: "invalid" } | { kind: "unavailable" };

const WEEKDAY_NAMES = ["Sunday", ...WEEKDAYS.map((name) => name.charAt(0).toUpperCase() + name.slice(1))];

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
      if (certKind(result.text) !== null) {
        return readCertReply(result.text, await readCertifications(), { instruction });
      }
      if (listKind(result.text) !== null) {
        const section = listSection(result.text);
        const entries = section === null ? [] : await readListEntries(section);
        return readListReply(result.text, entries, { instruction });
      }
      const profile = profileKind(result.text);
      if (profile !== null) {
        return readProfileReply(result.text, profile === "profile-edit" ? await readProfileForAssistant() : null, {
          instruction,
        });
      }
      const post = postKind(result.text);
      if (post !== null) {
        const records = post === "post-edit" || post === "post-delete" ? await readPostsForAssistant() : [];
        return readPostReply(result.text, records, { instruction, today });
      }
      if (noteKind(result.text) !== null) {
        return readNoteReply(result.text, await readNotesForAssistant(), { instruction }, readNoteForAssistant);
      }
      const subscription = subscriptionKind(result.text);
      if (subscription !== null) {
        const stored = subscription === "sub-many" ? [] : await readSubscriptionsForAssistant();
        return readSubscriptionReply(result.text, stored, { instruction });
      }
      const kind = editKind(result.text);
      if (kind !== null) {
        const data = await readBoard(editNeedsChoices(result.text));
        return readEditReply(result.text, data, { today, tagNames, instruction });
      }
      return readModelReply(result.text, { today, tagNames, instruction });
    },
  };
}
