import { certificationFromData, certificationToData } from "@/lib/admin/certifications";
import type { CertificationContent } from "@/lib/admin/certifications";
import { sameContent } from "@/lib/admin/assistantCert";
import type { CertDeletion, CertEditProposal } from "@/lib/admin/assistantCert";
import { bottomPosition } from "@/lib/admin/list";
import type { ListStore } from "@/lib/admin/list";
import { createHttpListStore, ListNotFoundError } from "@/lib/admin/listClient";

export type CertAddResult = { ok: true } | { ok: false; kind: "not-saved" };
export type CertEditResult = { ok: true } | { ok: false; kind: "not-saved" | "changed" | "gone" };
export type CertDeleteResult = { ok: true } | { ok: false; kind: "not-deleted" | "changed" | "gone" };
export type CertStore = Pick<ListStore<CertificationContent>, "load" | "add" | "update" | "remove">;

const defaultStore: CertStore = createHttpListStore<CertificationContent>(
  "/api/admin/certifications/",
  certificationFromData,
  certificationToData,
);

export async function approveCertAdd(content: CertificationContent, store: CertStore = defaultStore): Promise<CertAddResult> {
  try {
    const entries = await store.load();
    await store.add(content, bottomPosition(entries));
    return { ok: true };
  } catch {
    return { ok: false, kind: "not-saved" };
  }
}

export async function approveCertEdit(edit: CertEditProposal, store: CertStore = defaultStore): Promise<CertEditResult> {
  try {
    const entries = await store.load();
    const entry = entries.find((item) => item.id === edit.entryId);
    if (entry === undefined) return { ok: false, kind: "gone" };
    if (!sameContent(entry.content, edit.before)) return { ok: false, kind: "changed" };
    await store.update(edit.entryId, edit.after);
    return { ok: true };
  } catch (error) {
    return { ok: false, kind: error instanceof ListNotFoundError ? "gone" : "not-saved" };
  }
}

export async function confirmCertDelete(deletion: CertDeletion, store: CertStore = defaultStore): Promise<CertDeleteResult> {
  try {
    const entries = await store.load();
    const entry = entries.find((item) => item.id === deletion.entryId);
    if (entry === undefined) return { ok: false, kind: "gone" };
    if (!sameContent(entry.content, deletion.before)) return { ok: false, kind: "changed" };
    await store.remove(deletion.entryId);
    return { ok: true };
  } catch (error) {
    return { ok: false, kind: error instanceof ListNotFoundError ? "gone" : "not-deleted" };
  }
}
