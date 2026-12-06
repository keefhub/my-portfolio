=====================================================================
Task 1 — The post table, the set-up of posts, the combined read and the ask flow
Completed: 2026-12-06      Commit: 0bf1e91

Summary: A new table (post_search_parts, created by a new migration and on first use) holds the searchable pieces of the owner's posts, published and draft. When an all-courses question is asked, each post is set up for searching on the spot if its stored pieces do not match its current title and body (bounded in time, in ascending slug order, only the post's title and body are sent), pieces of deleted posts are removed, and the combined read returns note and post pieces together under the shared caps; a post source carries its slug, title and status (Published or Draft). A course-scoped question reads no post. Any failure to set up a post fails the whole question as unavailable. Posts' own saving, publishing and public reading are untouched.
Decisions: Post candidates merge with note candidates before the sort and limit in the stand-in. A vector count that differs from the piece count is a failure. Each taken piece carries a key ("n:" plus id or "p:" plus slug) for the caps and the source de-duplication. The post helpers sit after writeNoteParts in database.ts so the new names do not appear between ensureSchema and run<T>.
Deviations: None in the build.
Files changed: supabase/migrations/20261206010000_post_search_parts.sql (created), src/lib/server/postSearchStore.ts (created), src/lib/server/noteSearchSql.ts (modified), src/lib/server/database.ts (modified), src/lib/server/askStore.ts (modified), src/lib/admin/ask.ts (modified), e2e/ask-about-blog-posts.spec.ts (created)
E2E tests written: E2E-01 to E2E-18      Passed before the change: E2E-08, E2E-13, E2E-15 (guards).
Manual checks pending: None for this Task (the manual row is in Step 3).

Attempts: 1 (the implementer reported BLOCKED on a defect in the locked test E2E-05: its assertion that the answer request holds no "B-tree" can never pass because the request always starts with the question, which holds B-tree; the test author corrected the test to check the notes block and post-only markers; the implementation was not changed. The spec row's wording has the same defect; see the next entry.)
Auto-revisions: None.
Mechanical gate: PASS (warnings: none)
Tier: high (spec Risk: high; large-diff, 340 non-test lines)
Review: risk reviewer PASS (review 1)
Findings: none
=====================================================================

=====================================================================
Task 2 — The browser reads post sources and the Ask screen shows and opens them
Completed: 2026-12-06      Commit: 4f44d8e

Summary: The Ask screen lists a post source with its title and a "Post: Published" or "Post: Draft" label (a plain span beside the title button); choosing it opens that post in the Posts section through the same open-by-id path as global search, with the leave guard, and a post that no longer exists shows "That entry could not be found.". Note sources open Notes as before. The browser reader accepts exactly the note shape or the post shape and treats anything else as a failure.
Decisions: List rows are keyed "note:" or "post:" plus the id. The status text uses the foreground token like the course text (never the muted tokens, which fail the contrast check). AdminPanel's onOpenPost calls pickResult for the blog-posts section so the leave guard applies.
Deviations: None.
Files changed: src/lib/admin/askClient.ts (modified), src/app/components/admin/AskPanel.tsx (modified), src/app/components/admin/KnowledgeBase.tsx (modified), src/app/components/admin/AdminPanel.tsx (modified), e2e/ask-about-blog-posts.spec.ts (modified)
E2E tests written: E2E-19 to E2E-25      Passed before the change: None.
Manual checks pending: None for this Task.

Attempts: 1
Auto-revisions: None.
Mechanical gate: PASS (warnings: none)
Tier: high (spec Risk: high)
Review: risk reviewer PASS (review 1)
Findings: none
=====================================================================

=====================================================================
Task 3 — Describe the post search in the standing docs
Completed: 2026-12-06      Commit: 7b9ed36

Summary: CLAUDE.md's ask route row and Content storage paragraph now say that an all-courses question also searches the owner's posts (published and draft), that a post's title and body are sent to the search service when it is set up at question time and its pieces are kept in the post_search_parts table, and that a one-course question reads no post; Reference.md describes the post set-up, the combined read and the post sources on the Ask screen. OVERVIEW.md was left untouched on purpose (open question OQ-6).
Decisions: The clauses were appended in place at the packet's insertion points.
Deviations: None.
Files changed: CLAUDE.md (modified), Reference.md (modified), e2e/ask-about-blog-posts.spec.ts (modified)
E2E tests written: E2E-26      Passed before the change: None.
Manual checks pending: E2E-27 (SIT, real keys: a question about a published post and one about a draft post each name that post, the draft labelled Draft; never run).

Attempts: 1
Auto-revisions: None.
Mechanical gate: PASS (warnings: none)
Tier: low
Review: none (tier low)
Findings: none
=====================================================================

