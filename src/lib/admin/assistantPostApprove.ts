import type { BlogPostContent } from "@/lib/admin/blogposts";
import type { PostDeletion, PostEditProposal } from "@/lib/admin/assistantPosts";
import type { ListStore } from "@/lib/admin/list";
import type { createHttpListStore as CreateStore } from "@/lib/admin/listClient";
import { approveAdd, approveEdit, confirmDelete, isNamed } from "./assistantApproveCore";
import type { AddResult, ApproveStore, DeleteResult, EditResult } from "./assistantApproveCore";
import { sameContent } from './assistantPosts';

export type PostStore = Pick<ListStore<BlogPostContent>, "load" | "add" | "update" | "remove">;

let httpStore: PostStore | null = null;

async function defaultStore(): Promise<PostStore> {
  if (httpStore === null) {
    const create: typeof CreateStore = (await import('./listClient')).createHttpListStore;
    const { blogPostFromData, blogPostToData } = await import('./blogposts');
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

export function approvePostAdd(content: BlogPostContent, store?: PostStore): Promise<AddResult> {
  return approveAdd(adapt(store), content, (error) => isNamed(error, "ListConflictError"));
}

export function approvePostEdit(edit: PostEditProposal, store?: PostStore): Promise<EditResult> {
  return approveEdit(adapt(store), edit.entryId, edit.before, edit.after, sameContent);
}

export function confirmPostDelete(deletion: PostDeletion, store?: PostStore): Promise<DeleteResult> {
  return confirmDelete(adapt(store), deletion.entryId, deletion.before, sameContent);
}
