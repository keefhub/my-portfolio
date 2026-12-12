import type { BlogPostContent } from "@/lib/admin/blogposts";
import type { PostDeletion, PostEditProposal } from "@/lib/admin/assistantPosts";
import type { ListStore } from "@/lib/admin/list";
import type { createHttpListStore as CreateStore } from "@/lib/admin/listClient";
import { sameContent } from './assistantPosts';

export type PostStore = Pick<ListStore<BlogPostContent>, "load" | "add" | "update" | "remove">;
export type PostAddResult = { ok: true } | { ok: false; kind: "taken" | "not-saved" };
export type PostEditResult = { ok: true } | { ok: false; kind: "not-saved" | "changed" | "gone" };
export type PostDeleteResult = { ok: true } | { ok: false; kind: "not-deleted" | "changed" | "gone" };

let httpStore: PostStore | null = null;

async function defaultStore(): Promise<PostStore> {
  if (httpStore === null) {
    const create: typeof CreateStore = (await import('./listClient')).createHttpListStore;
    const { blogPostFromData, blogPostToData } = await import('./blogposts');
    httpStore = create<BlogPostContent>("/api/admin/blog-posts/", blogPostFromData, blogPostToData);
  }
  return httpStore;
}

function isNamed(error: unknown, name: string): boolean {
  return error instanceof Error && error.name === name;
}

export async function approvePostAdd(content: BlogPostContent, store?: PostStore): Promise<PostAddResult> {
  try {
    await (store ?? (await defaultStore())).add(content, 0);
    return { ok: true };
  } catch (error) {
    return { ok: false, kind: isNamed(error, "ListConflictError") ? "taken" : "not-saved" };
  }
}

export async function approvePostEdit(edit: PostEditProposal, store?: PostStore): Promise<PostEditResult> {
  try {
    const used = store ?? (await defaultStore());
    const entries = await used.load();
    const entry = entries.find((item) => item.id === edit.entryId);
    if (entry === undefined) return { ok: false, kind: "gone" };
    if (!sameContent(entry.content, edit.before)) return { ok: false, kind: "changed" };
    await used.update(edit.entryId, edit.after);
    return { ok: true };
  } catch (error) {
    return { ok: false, kind: isNamed(error, "ListNotFoundError") ? "gone" : "not-saved" };
  }
}

export async function confirmPostDelete(deletion: PostDeletion, store?: PostStore): Promise<PostDeleteResult> {
  try {
    const used = store ?? (await defaultStore());
    const entries = await used.load();
    const entry = entries.find((item) => item.id === deletion.entryId);
    if (entry === undefined) return { ok: false, kind: "gone" };
    if (!sameContent(entry.content, deletion.before)) return { ok: false, kind: "changed" };
    await used.remove(deletion.entryId);
    return { ok: true };
  } catch (error) {
    return { ok: false, kind: isNamed(error, "ListNotFoundError") ? "gone" : "not-deleted" };
  }
}
