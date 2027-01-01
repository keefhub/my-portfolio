import { answerFamily } from "@/lib/admin/assistantAnswers";
import { editFamily } from "@/lib/admin/assistantEdit";
import { listFamily } from "@/lib/admin/assistantLists";
import { noteFamily } from "@/lib/admin/assistantNotes";
import { askFamily } from "@/lib/admin/assistantQuestion";
import { postFamily } from "@/lib/admin/assistantPosts";
import { moneyFamily } from "@/lib/admin/assistantMoney";
import { profileFamily } from "@/lib/admin/assistantProfile";

// Every family of model kinds the assistant reads. The server's reply type is derived from this list, so a family left out of
// it also leaves its kinds out of that type, which the check against the browser's reply kinds then reports. Client-safe.
export const ASSISTANT_FAMILIES = [listFamily, profileFamily, postFamily, noteFamily, editFamily, askFamily, moneyFamily, answerFamily] as const;
