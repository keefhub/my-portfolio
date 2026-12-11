import { blogPostFromData, blogPostToData } from "./blogposts";
import type { BlogPostContent } from "./blogposts";
import { sameContent } from "./assistantPosts";
import type { PostDeletion, PostEditProposal } from "./assistantPosts";
import type { ListStore } from "./list";
import { createHttpListStore, ListConflictError, ListNotFoundError } from "./listClient";

export type PostStore = Pick<ListStore<BlogPostContent>, "load" | "add" | "update" | "remove">;
export type PostAddResult = { ok: true } | { ok: false; kind: "taken" | "not-saved" };
export type PostEditResult = { ok: true } | { ok: false; kind: "not-saved" | "changed" | "gone" };
export type PostDeleteResult = { ok: true } | { ok: false; kind: "not-deleted" | "changed" | "gone" };

let httpStore: PostStore | null = null;

function defaultStore(): PostStore {
  if (httpStore === null) {
    httpStore = createHttpListStore<BlogPostContent>("/api/admin/blog-posts/", blogPostFromData, blogPostToData);
  }
  return httpStore;
}

export async function approvePostAdd(content: BlogPostContent, store?: PostStore): Promise<PostAddResult> {
  try {
    await (store ?? defaultStore()).add(content, 0);
    return { ok: true };
  } catch (error) {
    return { ok: false, kind: error instanceof ListConflictError ? "taken" : "not-saved" };
  }
}

export async function approvePostEdit(edit: PostEditProposal, store?: PostStore): Promise<PostEditResult> {
  try {
    const used = store ?? defaultStore();
    const entries = await used.load();
    const entry = entries.find((item) => item.id === edit.entryId);
    if (entry === undefined) return { ok: false, kind: "gone" };
    if (!sameContent(entry.content, edit.before)) return { ok: false, kind: "changed" };
    await used.update(edit.entryId, edit.after);
    return { ok: true };
  } catch (error) {
    return { ok: false, kind: error instanceof ListNotFoundError ? "gone" : "not-saved" };
  }
}

export async function confirmPostDelete(deletion: PostDeletion, store?: PostStore): Promise<PostDeleteResult> {
  try {
    const used = store ?? defaultStore();
    const entries = await used.load();
    const entry = entries.find((item) => item.id === deletion.entryId);
    if (entry === undefined) return { ok: false, kind: "gone" };
    if (!sameContent(entry.content, deletion.before)) return { ok: false, kind: "changed" };
    await used.remove(deletion.entryId);
    return { ok: true };
  } catch (error) {
    return { ok: false, kind: error instanceof ListNotFoundError ? "gone" : "not-deleted" };
  }
}
