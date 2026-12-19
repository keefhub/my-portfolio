import { missingPublishTag } from "./blogposts";
import type { BlogPostContent } from "@/lib/admin/blogposts";
import type { PostDeletion, PostEditProposal } from "@/lib/admin/assistantPosts";
import type { ListStore } from "@/lib/admin/list";
import { approveAdd, approveEdit, confirmDelete, isConflict } from "./assistantApproveCore";
import type { AddResult, ApproveStore, DeleteResult, EditResult } from "./assistantApproveCore";
import { sameContent } from "./assistantPosts";

export type PostStore = Pick<ListStore<BlogPostContent>, "load" | "add" | "update" | "remove">;

let httpStore: PostStore | null = null;

// The client store and the post mapping load on first use, so the specs that pass their own store run in plain Node.
async function defaultStore(): Promise<PostStore> {
  if (httpStore === null) {
    const create = (await import("./listClient")).createHttpListStore;
    const { blogPostFromData, blogPostToData } = await import("./blogposts");
    httpStore = create<BlogPostContent>("/api/admin/blog-posts/", blogPostFromData, blogPostToData);
  }
  return httpStore;
}

function adapt(store: PostStore | undefined): ApproveStore<BlogPostContent> {
  const used = async (): Promise<PostStore> => store ?? defaultStore();
  return {
    load: async () => (await used()).load(),
    add: async (content) => (await used()).add(content, 0),
    change: async (id, content) => (await used()).update(id, content),
    remove: async (id) => (await used()).remove(id),
  };
}

// The add path is not checked for a tag: an assistant add is always a draft, and a draft needs no tag.
export function approvePostAdd(content: BlogPostContent, store?: PostStore): Promise<AddResult> {
  return approveAdd(adapt(store), content, isConflict);
}

export async function approvePostEdit(edit: PostEditProposal, store?: PostStore): Promise<EditResult> {
  if (missingPublishTag(edit.after)) return { ok: false, kind: "tag-required" };
  return approveEdit(adapt(store), edit.entryId, edit.before, edit.after, sameContent);
}

export function confirmPostDelete(deletion: PostDeletion, store?: PostStore): Promise<DeleteResult> {
  return confirmDelete(adapt(store), deletion.entryId, deletion.before, sameContent);
}
