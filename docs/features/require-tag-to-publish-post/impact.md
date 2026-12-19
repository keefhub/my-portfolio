# A Published Post Needs A Tag — Impact

> Spec: [spec.md](spec.md). Date: 2026-12-19.

## Files

| Path | Class | Verified | Callers affected | Why |
| ---- | ----- | -------- | ---------------- | --- |
| src/lib/admin/blogposts.ts | change | opened | editor, postStore, assistantPosts, historyStore | `missingPublishTag`, message, `errors.tags` |
| src/lib/server/postStore.ts | change | opened | blog-posts route | `tag-required` answer |
| src/app/api/admin/blog-posts/route.ts | change | opened | panel, e2e | maps to 400 |
| src/lib/server/historyStore.ts | change | opened (restore, lines 75-88) | history route | refuse untagged published version |
| src/app/components/admin/BlogPostsEditor.tsx | change | opened | panel | FieldError under Tags |
| src/lib/admin/assistantPostApprove.ts | change | opened | AssistantPostCards, assistant-drafts spec E2E-23 | refuse before store |
| src/app/components/admin/AssistantPostCards.tsx | change | opened | assistant chat | message |
| e2e/require-tag-to-publish-post.spec.ts | add | `ls e2e` (absent) | none | feature spec |
| earlier e2e specs listed in Step 1 | change | `grep "draft: false"` | none | add a tag to published fixtures saved through the route |
| src/lib/admin/assistantPosts.ts | don't-touch | design | assistant | D6 |
| src/app/components/admin/ListEditor.tsx | don't-touch | design | all list editors | D3 |
| src/lib/admin/listClient.ts | don't-touch | design | all list editors | D3 |
| src/app/blog/page.tsx | don't-touch | design | public blog | D9 |
| src/app/rss.xml/route.ts | don't-touch | design | feed | D9 |
| src/app/sitemap.ts | don't-touch | design | sitemap | D9 |

## Safety facts

| Change | Safety fact | Level reached (1–5) | Proof |
| ------ | ----------- | ------------------- | ----- |
| `checkBlogPost` gains `errors.tags` | Every writer of a post (editor, store, assistant) already runs `checkBlogPost`; drafts pass unchanged | 3 | opened `postStore.checkedContent`; `ListEditor` per design |
| `postStore` new reason | The route is the only caller of `add`/`update` | 3 | opened route |
| `restore` refusal | Only `historyStore` writes versions back to `blog_posts` | 3 | opened restore |
| `approvePostEdit` result widened | `AssistantPostCards` intercepts `tag-required` before `changeOutcome`, so `changeOutcome` and its type are untouched | 3 | opened `AssistantPostCards.tsx:126`, `AssistantCardParts.tsx:61-71` |
| `restore` reads a version | Content is built with `blogPostFromData`, draft flag from `version.status` | 3 | opened `historyStore.restore`, `describe()` |

**Risks**: earlier specs that publish untagged posts through the route fail (D8, Step 1 Files). A published untagged post cannot be re-saved as published until tagged (intended, D7).
**Before merge**: E2E-03, E2E-08 and E2E-11 cover the owner-visible paths.
