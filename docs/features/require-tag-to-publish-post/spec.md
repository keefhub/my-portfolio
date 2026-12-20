# A Published Post Needs A Tag — Feature Specification

> Story: [story.md](story.md). Impact: [impact.md](impact.md). Design: docs/requirements/blog-tags-and-filter-design.md.
> Version 3 · 2026-12-19

## 1. Scenarios

| Scenario (story.md) | Test rows |
| --- | --- |
| Owner publishes a post that has a tag | E2E-01 |
| Owner tries to publish a post that has no tags | E2E-02, E2E-03, E2E-09, E2E-13 |
| Owner saves a draft that has no tags | E2E-04 |
| Autosave keeps a fresh untagged draft | E2E-05, E2E-06 |
| Owner publishes a post whose tags are only blanks | E2E-07 |
| Owner removes the last tag from a published post | E2E-08 |
| Assistant proposal would leave a published post with no tags | E2E-10, E2E-11 |

## 2. Decisions

- D1 — The rule is the design's `missingPublishTag` in `src/lib/admin/blogposts.ts`, applied through `checkBlogPost` as `errors.tags`; no second statement of the rule or of its text anywhere (design B6). [auto]
- D2 — A tag counts only after `parseTags` (trimmed, non-empty), so commas and spaces alone are no tag. [auto]
- D3 — The editor's client check refuses an untagged published post before any request, for save and for autosave, so the server's `tag-required` reply only reaches a hand-made request; no change to `ListEditor.tsx` or `listClient.ts`. [auto]
- D4 — A refused write stores nothing and adds no saved version (the refusal happens before `insertPostRecord`/`updatePostRecord`). [auto]
- D5 — A restore of a saved version that is published with no tag answers `"invalid"` and writes nothing, so the history cannot bring back what a save would refuse; the history route and its panel message are unchanged. [auto]
- D6 — The assistant's proposal stays approvable (`problemsOf` unchanged); the refusal happens on Approve, before any load or save, and the card stays open with the message added to the chat log. The server refuses the same edit anyway. [auto]
- D7 — Posts already published with no tag stay as they are in the store and on the public blog; the rule bites only on their next save as published. Saving one as Draft is allowed. [human: intent §2.4]
- D8 — Earlier specs that save a published post with no tag through the route or editor get one tag added to that fixture; fixtures written straight into the stand-in database file are untouched. [auto]
- D9 — Nothing publishes, no public page, feed or sitemap changes, no new dependency, setting, route or table. [human: intent §2.4]

## 3. Contract

### Shared pieces
- `missingPublishTag(content: BlogPostContent): boolean` in `src/lib/admin/blogposts.ts`: true when `content.status === "Published"` and `parseTags(content.tags)` is empty.
- `BLOG_MESSAGES.tagRequired` in the same file: `At least one tag is needed to publish a post.`
- `checkBlogPost` returns `{ ok: false, errors: { tags: BLOG_MESSAGES.tagRequired, … } }` when `missingPublishTag` holds (alongside any other field errors). A draft with no tag passes as today.
- `postStore.ts`: `add` answers `{ ok: false, reason: "tag-required" }` and `update` answers `"tag-required"` when the check failed on `tags` alone; if other fields are also invalid the answer stays `"invalid"`. In `update`, a body whose `content.slug` differs from the id stays `"invalid"` and is decided first, before the tag check.
- `historyStore.restore` (blog-posts): builds `blogPostFromData({ ...version.data, slug: target.id, draft: version.status !== "published" })` (the draft flag comes from the version's `status`, not from its data); when `missingPublishTag` of it holds it returns `"invalid"` before `updatePostRecord`. A version whose data is not an object is handled as today.
- `assistantPostApprove.ts`: `approvePostEdit` returns `EditResult | { ok: false; kind: "tag-required" }` (`changeOutcome` in `AssistantCardParts.tsx` stays as it is; `AssistantPostCards.tsx` handles the new kind itself, see Step 2); when `missingPublishTag(edit.after)` holds it returns that before any store call.

### Routes
`/api/admin/blog-posts/`: POST and PUT?id= answer `400 { "error": "tag-required" }` for a published body with no tag, after the owner check, nothing stored. Every other answer is unchanged. The history restore answers its existing 400 `{ "error": "invalid" }` for the case in D5.

### Visible text
- `At least one tag is needed to publish a post.` under the Tags field of the post editor (`FieldError` with `id="blog-tags-error"`, the Tags input given `fieldProps("blog-tags-error", errors.tags)`), and as a line in the assistant chat log (the card's `say`, the card staying open) on a refused Approve. No other new text.

### Must not
No new route, table, dependency or setting; no change to `ListEditor.tsx`, `listClient.ts`, `assistantPosts.ts` (`problemsOf`), the history route, the public blog, the feed or the sitemap; no copy of the rule or of its text outside `blogposts.ts`.

## 4. Test rows

Rows use the stand-in database and the owner session as the neighbouring blog specs do.

| ID | Scenario | Method | Start | Action | Expected |
| --- | --- | --- | --- | --- | --- |
| E2E-01 | Owner publishes a post that has a tag | e2e | Owner signed in; new post with title, excerpt, date, slug `tagged-post`, body, Tags `react` | Set Status to Published, save; also POST `{content:{…,tags:["react"],draft:false}}` | Editor shows the saved state with no tag message; route answers 200; stored post is published with tags `["react"]` |
| E2E-02 | Owner tries to publish a post that has no tags | e2e | POST then PUT with `draft:false` and `tags:[]`, and once with `tags` omitted | Send the requests | Each answers `400 {error:"tag-required"}`; the store holds no new post; a PUT leaves the stored post and its saved-version count unchanged |
| E2E-03 | Owner tries to publish a post that has no tags | e2e | Editor with a new post, all fields filled, Tags empty | Set Status to Published, save | The text `At least one tag is needed to publish a post.` shows under Tags; every typed value is still in the editor; the store has no published post |
| E2E-04 | Owner saves a draft that has no tags | e2e | Editor with a complete new post, Tags empty, Status Draft | Save | Post stored as draft with `tags:[]`; the tag message is not on the page |
| E2E-05 | Autosave keeps a fresh untagged draft | e2e | A stored complete draft post with Tags empty, opened in the editor (mode edit), autosave on as in `cms-autosave.spec.ts` | Change the Title and wait for autosave (the wait `cms-autosave.spec.ts` uses) | Stored post has the new title, is a draft with `tags:[]`; the tag message is not on the page |
| E2E-06 | Autosave keeps a fresh untagged draft | e2e | Stored published post with tag `react` opened in the editor | Clear Tags, wait for autosave (the wait `cms-autosave.spec.ts` uses) | Nothing is written (stored post still has `react`, is published, saved-version count unchanged); the tag message shows under Tags |
| E2E-07 | Owner publishes a post whose tags are only blanks | e2e | Editor, complete post, Tags `, ,  ,` | Set Status Published, save | Message `At least one tag is needed to publish a post.`; the store has no published post; a route PUT with `tags:[" ",","]` and `draft:false` answers 400 `tag-required` |
| E2E-08 | Owner removes the last tag from a published post | e2e | Stored published post `kept-tag` with tags `["react"]`, opened in the editor | Clear Tags, save; then PUT the same body | Message shown; stored post still has tags `["react"]` and is published; the PUT answers 400 `tag-required`; no new saved version |
| E2E-09 | Owner tries to publish a post that has no tags | e2e | A post whose saved versions include a published version with no tag (seeded into the stand-in version store as `cms-entry-history.spec.ts` does) and a newer version | POST the history restore of that version for `blog-posts` | Answers the existing 400 `invalid`; the stored post is unchanged; a restore of a published version that has a tag still answers 200 |
| E2E-10 | Assistant proposal would leave a published post with no tags | e2e | `approvePostEdit` with an edit whose `after` is published with `tags:""` and a recording store | Call it | Returns `{ ok: false, kind: "tag-required" }`; the store's `load`, `update` and `add` are never called; with `after.tags = "react"` it returns `{ ok: true }` |
| E2E-11 | Assistant proposal would leave a published post with no tags | e2e | Stored published post with tag `react`; send the instruction the stand-in of `assistant-drafts-blog-posts.spec.ts` maps to a tags edit (`change the tags of <post title> to` with no tag left, the edit `editBy({ tags: [] })`); proposal card shown | Press Approve | The chat log (`getByRole("log", { name: "Assistant chat" })`) shows `At least one tag is needed to publish a post.`; the card stays open (group `Proposed post change` still has Approve); the stored post keeps `["react"]` and stays published |
| E2E-12 | Owner tries to publish a post that has no tags | e2e | `[guard]` Stored post published with no tags (written into the stand-in file directly) | GET the published read; PUT it with `draft:true` and no tags | The published read still lists it; the PUT answers 200 and the post is a draft |
| E2E-13 | Owner tries to publish a post that has no tags | e2e | `[regression]` Stored published post `restore-keep` with tag `react`; its saved versions (seeded into the stand-in version store as E2E-09 does) include a published version with no tags | POST the history restore of that version for `blog-posts` as the owner | Answers 400 `{error:"invalid"}`; the stored post is unchanged (published, tags `["react"]`) and its saved-version count is unchanged |

## 8. Steps

### Step 1 — The rule, the server refusal, the restore refusal and the editor message

- **Tests:** E2E-01, E2E-02, E2E-03, E2E-04, E2E-05, E2E-06, E2E-07, E2E-08, E2E-09, E2E-12
- **Depends on:** none
- **Files:**
  - change `src/lib/admin/blogposts.ts`
  - change `src/lib/server/postStore.ts`
  - change `src/app/api/admin/blog-posts/route.ts`
  - change `src/lib/server/historyStore.ts`
  - change `src/app/components/admin/BlogPostsEditor.tsx`
  - add `e2e/require-tag-to-publish-post.spec.ts`
  - change `e2e/owner-manages-blog-posts.spec.ts`
  - change `e2e/owner-publishes-blog-posts.spec.ts`
  - change `e2e/owner-publishes-posts-to-feeds.spec.ts`
  - change `e2e/owner-previews-blog-post.spec.ts`
  - change `e2e/cms-post-library-images.spec.ts`
  - change `e2e/cms-post-visual-editor.spec.ts`
  - change `e2e/cms-post-date-calendar.spec.ts`
  - change `e2e/cms-autosave.spec.ts`
  - change `e2e/cms-editor-save-state.spec.ts`
  - change `e2e/cms-entry-history.spec.ts`
  - change `e2e/cms-publish-tracking.spec.ts`
  - change `e2e/cms-reorder-entries.spec.ts`
  - change `e2e/cms-entry-lists.spec.ts`
  - change `e2e/cms-global-search.spec.ts`
  - change `e2e/blog-featured-and-readable-posts.spec.ts`
  - change `e2e/golden-pothos-site-frame.spec.ts`
  - change `e2e/retire-repo-content.spec.ts`
  - change `e2e/site-survives-database-outage.spec.ts`
  - change `e2e/ask-about-blog-posts.spec.ts`
  - change `e2e/ask-chat-and-courses-acceptance.spec.ts`
  - change `e2e/ask-follow-ups-in-a-chat.spec.ts`
  - change `e2e/ask-from-tasks.spec.ts`
  - change `e2e/ask-several-courses.spec.ts`
  - change `e2e/saved-ask-conversations.spec.ts`
  - change `e2e/knowledge-base-acceptance.spec.ts`
  - change `e2e/assistant-drafts-blog-posts.spec.ts`
  - change `e2e/assistant-suggests-profile-and-post-fields.spec.ts`
- **Risk:** high — implements who may publish (the server refuses any untagged published save, including restore).
- **Verify:**
  - `npx playwright test e2e/require-tag-to-publish-post.spec.ts -g "E2E-0[1-9]|E2E-12"` → 10 passed
  - `npx playwright test e2e/owner-manages-blog-posts.spec.ts e2e/owner-publishes-blog-posts.spec.ts e2e/cms-autosave.spec.ts --workers=1` → existing specs pass
- **Stop-if:** `ListEditor` does not run `check` before autosave.
- **Notes:** Earlier specs are edited only where a published fixture is saved through the route or editor without a tag (D8): add one tag. Find them with `git grep -ln 'draft: false' e2e` and keep only a fixture saved through the route or editor with `tags` empty; add the tag `"tagged"`; leave a listed file with no such fixture unchanged. Reuse `FieldError` and `fieldProps` of `formParts.tsx`; the Tags input follows the other fields' pattern.

### Step 2 — The assistant's approve refuses an untagged published result

- **Tests:** E2E-10, E2E-11
- **Depends on:** Step 1
- **Files:**
  - change `src/lib/admin/assistantPostApprove.ts`
  - change `src/app/components/admin/AssistantPostCards.tsx`
  - change `e2e/require-tag-to-publish-post.spec.ts`
- **Risk:** low — reuses `missingPublishTag`; the server rule already refuses the write.
- **Verify:**
  - `npx playwright test e2e/require-tag-to-publish-post.spec.ts -g "E2E-10|E2E-11"` → 2 passed
  - `npx playwright test e2e/assistant-drafts-blog-posts.spec.ts --workers=1` → existing specs pass
- **Stop-if:** none.
- **Notes:** In the `approve` of the post edit card in `AssistantPostCards.tsx`, take the result first; when `!result.ok && result.kind === "tag-required"` return `{ say: BLOG_MESSAGES.tagRequired }` (no state, card stays open), else pass it to `changeOutcome` unchanged. `AssistantCardParts.tsx` is not changed.

### Step 3 — thermos fix (Q1): one typed publish-check result, the store only maps it

- **Tests:** none (structure only; behaviour unchanged: 400 `tag-required` for a published untagged body, `invalid` otherwise, held by the earlier Steps' rows)
- **Depends on:** Step 1
- **Files:**
  - change `src/lib/admin/blogposts.ts`
  - change `src/lib/server/postStore.ts`
- **Risk:** high — it changes who may publish (the server's refusal path).
- **Verify:**
  - `npm run typecheck`
  - `npm run lint:new`
  - `npx playwright test e2e/require-tag-to-publish-post.spec.ts --workers=1` → existing rows pass
  - `npx playwright test e2e/owner-manages-blog-posts.spec.ts e2e/owner-publishes-blog-posts.spec.ts e2e/cms-autosave.spec.ts --workers=1` → existing specs pass
- **Stop-if:** the fix needs a change to `checkBlogPost`'s own return value or to `ListCheck` (`ListEditor` depends on both; build on them, do not alter them).
- **Notes:** Builds on `checkBlogPost` and `missingPublishTag` of `blogposts.ts`; no new file.
- **Done when:**
  - `blogposts.ts` exports one function (e.g. `checkBlogPostForStore(input: BlogPostContent)`) returning `{ ok: true; content } | { ok: false; reason: "tag-required"; content } | { ok: false; reason: "invalid" }`, built on `checkBlogPost` and `missingPublishTag`; `content` is the trimmed content `checkBlogPost` returns.
  - The reason is `"tag-required"` exactly when `missingPublishTag(input)` holds and `checkBlogPost` of the same input with `status` set to `"Draft"` passes; any other failure is `"invalid"`. Nothing inspects `Object.keys(errors)`.
  - `checkBlogPost`, `ListCheck`, `BLOG_MESSAGES.tagRequired` and the editor's path are unchanged.
  - `postStore.ts` no longer has the `Checked` type or the `fields.length === 1 && fields[0] === "tags"` test, and `shaped.slug.trim()` is not re-read there.
  - `postStore.ts`'s body check (`checkedContent`) only shapes the body (`plainObject`, `blogPostShape`) and returns the new function's result; `add` maps `reason` to `{ ok: false, reason }` and `update` maps it to `"invalid"` / `"tag-required"`.
  - In `update`, a result whose `content.slug` differs from `id` answers `"invalid"` before the tag reason is returned (Contract rule kept), using the `content` the result carries, not a second read of the body.
  - The route, the history store, `assistantPostApprove.ts` and every e2e file are untouched.

### Step 4 — thermos fix (Q2): one publish-rule helper for a stored version, restore only calls it

- **Tests:** E2E-13 `[regression]` (behaviour already holds from Step 1, so it may pass before the code; it must fail if the restore stopped refusing) `[auto: orchestrator]`
- **Depends on:** Step 1
- **Files:**
  - change `src/lib/admin/blogposts.ts`
  - change `e2e/require-tag-to-publish-post.spec.ts`
  - change `src/lib/server/historyStore.ts`
  - change `e2e/ask-about-blog-posts.spec.ts`
  - change `e2e/assistant-suggests-profile-and-post-fields.spec.ts`
  - change `e2e/cms-admin-redesign-acceptance.spec.ts`
  - change `e2e/cms-entry-history.spec.ts`
  - change `e2e/cms-panel-shell.spec.ts`
  - change `e2e/cms-post-library-images.spec.ts`
  - change `e2e/cms-post-visual-editor.spec.ts`
  - change `e2e/group-admin-menu-sections.spec.ts`
  - change `e2e/hosting-and-backend-migration-acceptance.spec.ts`
  - change `e2e/knowledge-base-acceptance.spec.ts`
  - change `e2e/public-site-reads-database-acceptance.spec.ts`
  - change `e2e/quiz-and-flashcards-from-notes.spec.ts`
  - change `e2e/summaries-from-notes.spec.ts`
- **Risk:** high — it changes who may publish (the restore refusal path).
- **Verify:**
  - `npm run typecheck`
  - `npm run lint:new`
  - `npx playwright test e2e/require-tag-to-publish-post.spec.ts --workers=1` → existing rows pass
  - `npx playwright test e2e/cms-entry-history.spec.ts --workers=1` → existing specs pass
  - `npx playwright test e2e/ask-about-blog-posts.spec.ts --workers=1` → existing specs pass
  - `npx playwright test e2e/assistant-suggests-profile-and-post-fields.spec.ts --workers=1` → existing specs pass
  - `npx playwright test e2e/cms-admin-redesign-acceptance.spec.ts --workers=1` → existing specs pass
  - `npx playwright test e2e/cms-panel-shell.spec.ts --workers=1` → existing specs pass
  - `npx playwright test e2e/cms-post-library-images.spec.ts --workers=1` → existing specs pass
  - `npx playwright test e2e/cms-post-visual-editor.spec.ts --workers=1` → existing specs pass
  - `npx playwright test e2e/group-admin-menu-sections.spec.ts --workers=1` → existing specs pass
  - `npx playwright test e2e/hosting-and-backend-migration-acceptance.spec.ts --grep "E2E-ACC-12" --workers=1` → existing specs pass `[auto: orchestrator]` (only the test the repair touches; that spec's looped titles cannot be matched by the red check and four of its tests already fail on origin/develop)
  - `npx playwright test e2e/require-tag-to-publish-post.spec.ts --workers=1 --grep "E2E-13"` → passes
  - `npx playwright test e2e/knowledge-base-acceptance.spec.ts --workers=1` → existing specs pass
  - `npx playwright test e2e/public-site-reads-database-acceptance.spec.ts --workers=1` → existing specs pass
  - `npx playwright test e2e/quiz-and-flashcards-from-notes.spec.ts --workers=1` → existing specs pass
  - `npx playwright test e2e/summaries-from-notes.spec.ts --workers=1` → existing specs pass
- **Stop-if:** the fix needs a change to `missingPublishTag`, `blogPostFromData` or `checkBlogPost` themselves (build on them, do not alter them).
- **Notes:** Builds on `blogPostFromData` and `missingPublishTag` of `blogposts.ts`; no new file.
- **Test-data repair** `[auto: orchestrator]`: Step 1 left some older specs failing with `tag-required` (only on this branch, not on `origin/develop`). In each of the 13 `e2e/*.spec.ts` files listed in Files, every fixture or UI flow that saves a post as published gets at least one tag (e.g. `tags: ["notes"]`, or one tag entered in the Tags field before publishing); a draft fixture is left as it is. No test title, assertion or expected value changes; a test whose assertion depends on an untagged published post would be a behaviour change: do not touch it, report BLOCKED.
- **Done when:**
  - `blogposts.ts` exports `versionBreaksPublishRule(data: unknown, status: string): boolean`, placed next to `blogPostFromData`, built on `blogPostFromData` and `missingPublishTag`.
  - It returns false when `data` is not a plain object (not an object, null or an array), as the restore's guard does today; otherwise it returns `missingPublishTag(blogPostFromData({ ...data, draft: status !== "published" }))`, the draft flag coming from `status`, not from the data.
  - `historyStore.ts` restore calls `versionBreaksPublishRule(version.data, version.status)` for the `blog-posts` section and returns `"invalid"` before `updatePostRecord` when it holds.
  - `historyStore.ts` no longer has the `typeof`/`null`/`Array.isArray` guard, the `Record<string, unknown>` cast or the hand-built `{ ...data, slug, draft }` object, and no longer imports `blogPostFromData` or `missingPublishTag` from `@/lib/admin/blogposts`.
  - `missingPublishTag`, `blogPostFromData`, `checkBlogPost`, `BLOG_MESSAGES.tagRequired` and the history route are unchanged; of the e2e files only `e2e/require-tag-to-publish-post.spec.ts` (the new E2E-13 row) and the 13 other listed in Files change, the 13 only as the test-data repair in Notes.

### Step 5 — thermos fix (Q3): the tag-required outcome joins the shared EditResult contract

- **Tests:** none (structure only; behaviour unchanged: an approved untagged published post edit leaves the card open with `BLOG_MESSAGES.tagRequired`, held by Step 2's rows)
- **Depends on:** Step 2
- **Files:**
  - change `src/lib/admin/assistantApproveCore.ts`
  - change `src/lib/admin/assistantPostApprove.ts`
  - change `src/app/components/admin/AssistantCardParts.tsx`
  - change `src/app/components/admin/AssistantPostCards.tsx`
- **Risk:** high — it widens the `EditResult` contract every assistant section's approve shares.
- **Verify:**
  - `npm run typecheck`
  - `npm run lint:new`
  - `npx playwright test e2e/require-tag-to-publish-post.spec.ts --workers=1` → existing rows pass
  - `npx playwright test e2e/assistant-drafts-blog-posts.spec.ts e2e/assistant-suggests-profile-and-post-fields.spec.ts e2e/assistant-manages-certifications.spec.ts e2e/assistant-manages-other-lists.spec.ts e2e/assistant-edits-profile.spec.ts e2e/assistant-writes-study-notes.spec.ts --workers=1` → existing specs pass
- **Stop-if:** widening `EditResult` breaks an exhaustive check in another section's approve or card file that cannot be fixed inside the Files above.
- **Notes:** Builds on `EditResult` of `assistantApproveCore.ts` and `changeOutcome` of `AssistantCardParts.tsx`; no new file. `changeOutcome`'s other callers pass no `tagRequired` line and behave as before.
- **Done when:**
  - `EditResult` in `assistantApproveCore.ts` includes `"tag-required"` in its `kind` union.
  - `changeOutcome` takes an optional `tagRequired?: string` in its `lines` and returns `{ say: lines.tagRequired }` (no `state`, so the card stays open) when `result.kind === "tag-required"` and the line is given; any other result is handled as before.
  - `assistantPostApprove.ts` no longer exports `PostEditResult`; `approvePostEdit` returns `Promise<EditResult>` and still returns `{ ok: false, kind: "tag-required" }` before any store call when `missingPublishTag(edit.after)` holds.
  - `AssistantPostCards.tsx` has no `"kind" in result` test and no `tag-required` branch before `changeOutcome`; the post edit card passes `tagRequired: BLOG_MESSAGES.tagRequired` in the lines it hands `changeOutcome`.
  - `approvePostAdd` in `assistantPostApprove.ts` has a comment saying the add path is not checked for a tag because an assistant add is always a draft.
  - `missingPublishTag`, `BLOG_MESSAGES.tagRequired`, the server, the history store and every e2e file are unchanged.

### Step 6 — thermos fix (Q13): validate once, one failure variant

- **Tests:** none (structure only; behaviour unchanged: 400 `tag-required` for a published post with no tag on POST and PUT, 400 `invalid` otherwise, drafts save without tags)
- **Depends on:** Step 3
- **Files:**
  - change `src/lib/admin/blogposts.ts`
  - change `src/lib/server/postStore.ts`
  - change `CLAUDE.md`
- **Risk:** high — it changes who may publish (the server's refusal path).
- **Verify:**
  - `npm run typecheck`
  - `npm run lint:new`
  - `npx playwright test e2e/require-tag-to-publish-post.spec.ts --workers=1` → existing rows pass
  - `npx playwright test e2e/owner-manages-blog-posts.spec.ts e2e/owner-publishes-blog-posts.spec.ts e2e/cms-autosave.spec.ts --workers=1` → existing specs pass
- **Stop-if:** the fix needs a change to `checkBlogPost`'s return value, to `ListCheck` or to any `BLOG_MESSAGES` text (`ListEditor` and the editor depend on them).
- **Notes:** Builds on `checkBlogPost`, `missingPublishTag` and `parseTags` of `blogposts.ts` and on `checkedContent` of `postStore.ts`; no new file. The tag-only case comes from the tag rule's own result inside the one pass, never from the keys of `errors` (thermos Q1 removed that).
- **Done when:**
  - `blogposts.ts` has one internal (not exported) function that trims the input into `content` and evaluates every rule once, returning the trimmed `content`, the errors of the rules other than the tag rule and a boolean for the tag rule (`missingPublishTag(content)`); `checkBlogPost` is built on it and returns exactly what it returned before (same `errors` keys and messages, same `ok: true` content).
  - `checkBlogPostForStore` is built on the same function, calls it once and never calls `checkBlogPost` or the evaluator a second time (the `{ ...input, status: "Draft" }` re-check is gone).
  - `StoreCheck` has `{ ok: true; content }` and exactly one `ok: false` variant, `{ ok: false; reason: "tag-required" | "invalid"; content: BlogPostContent }`, so `content` is present on every result; `reason` is `"tag-required"` exactly when the other rules have no error and the tag rule fails, otherwise `"invalid"`; nothing reads `Object.keys(errors)`.
  - `update` in `postStore.ts` has no order-sensitive narrowing chain: it answers `"invalid"` when `reason` is `invalid` or `content.slug` differs from `id` (also for `tag-required`), then `"tag-required"` for that reason, then saves; the slug comparison does not rely on narrowing by an earlier test.
  - `add` still maps `reason` straight to `{ ok: false, reason }`; `checkedContent` still answers `invalid` for a body that is not a plain object or has no content shape.
  - `checkBlogPost`, `ListCheck`, `missingPublishTag`, `BLOG_MESSAGES`, the route, the history store, `assistantPostApprove.ts` and every e2e file are unchanged.
  - The `/api/admin/blog-posts/` row of the Routes table in `CLAUDE.md` says a POST or PUT of a published post with no tag answers 400 `tag-required` and a draft saves without tags; nothing else in `CLAUDE.md` changes.

## Version history

| Version | Date | Change |
| --- | --- | --- |
| 3.1 | 2026-12-19 | Step 3 added: thermos fix Q1 (one typed publish-check result). |
| 3.2 | 2026-12-19 | Step 4 added: thermos fix Q2 (one publish-rule helper for a stored version). |
| 3.3 | 2026-12-19 | Step 5 added: thermos fix Q3 (tag-required joins the shared EditResult contract). |
| 3.4 | 2026-12-19 | Step 4 plan correction: 13 older e2e specs added to Files and Verify as a test-data repair (tag-required fixtures); no rule, row or decision changed. |
| 3.5 | 2026-12-19 | Step 4 plan correction: the hosting-and-backend-migration-acceptance Verify line narrowed to `--grep "E2E-ACC-12"`; no rule, row or decision changed. |
| 3.6 | 2026-12-19 | Step 4 rule revision: one `[regression]` row E2E-13 (restore of an untagged published version is refused) so red proves a new test; no other rule, row or decision changed. |
| 3.7 | 2026-12-20 | Step 6 added: thermos fix Q13 (validate once; one failure variant in StoreCheck; CLAUDE.md route row). |
