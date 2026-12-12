import { approveEdit } from "./assistantApproveCore";
import type { EditResult } from "./assistantApproveCore";
import type { ProfileEditProposal } from "@/lib/admin/assistantProfile";
import type { ProfileContent } from "@/lib/admin/profile";
import type * as PublishStatus from "@/lib/admin/publishStatus";
import type * as RestClient from "@/lib/admin/restClient";

export type ProfileStore = {
  load(): Promise<ProfileContent | null>;
  save(content: ProfileContent): Promise<void>;
};

// A local comparison: assistantProfile.ts uses the "@/" alias, which plain Node cannot load.
const sameProfile = (a: ProfileContent, b: ProfileContent): boolean =>
  JSON.stringify([a.name, a.headline, a.about, a.photo, a.email, a.resumeLink, a.socialLinks.map((l) => [l.label, l.url])]) ===
  JSON.stringify([b.name, b.headline, b.about, b.photo, b.email, b.resumeLink, b.socialLinks.map((l) => [l.label, l.url])]);

const PROFILE_URL = "/api/admin/profile/";

// restClient is loaded when the default store is used, so the specs that call approveProfileEdit
// with their own store in plain Node need no "@/" alias.
const send = async (method: string, body?: unknown): Promise<{ status: number; body: unknown }> =>
  ((await import("@/lib/admin/restClient")) as typeof RestClient).request(PROFILE_URL, method, body);

const defaultStore: ProfileStore = {
  async load() {
    const reply = await send("GET");
    const body = reply.body;
    if (reply.status !== 200 || typeof body !== "object" || body === null || !("profile" in body)) throw new Error("profile");
    const profile = (body as { profile: unknown }).profile;
    if (profile === null) return null;
    if (typeof profile !== "object") throw new Error("profile");
    return (await import("@/lib/admin/profile")).profileFromData(profile);
  },
  async save(content) {
    const reply = await send("PUT", content);
    if (reply.status !== 200) throw new Error("save");
    ((await import("@/lib/admin/publishStatus")) as typeof PublishStatus).announceContentChange();
  },
};

// The profile is one record: a store that holds none (null) reads as an empty list, so the core answers gone.
const PROFILE_ID = "profile";

export function approveProfileEdit(edit: ProfileEditProposal, store: ProfileStore = defaultStore): Promise<EditResult> {
  return approveEdit<ProfileContent, ProfileContent, ProfileContent>(
    {
      load: async () => {
        const loaded = await store.load();
        return loaded === null ? [] : [{ id: PROFILE_ID, content: loaded }];
      },
      add: () => Promise.reject(new Error("The profile is never added.")),
      change: (_id, content) => store.save(content),
      remove: () => Promise.reject(new Error("The profile is never deleted.")),
    },
    PROFILE_ID,
    edit.before,
    edit.after,
    sameProfile,
  );
}
