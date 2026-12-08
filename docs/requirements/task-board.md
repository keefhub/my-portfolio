# A private task board in the admin panel: decomposition

- **Intent:** `docs/requirements/task-board-intent.md`
- **Date:** 2026-12-08

## Restatement

Give the owner a private, Jira-like Tasks section in the admin panel, with columns they name and arrange, tasks that carry the detail they need (description, tags, priority, due date, checklist, dated notes, time, estimate, sprint, links), routine tasks that repeat, an Overview card, one 08:00 Singapore browser reminder, and answers in Ask from task text, with nothing about it ever visible on the public site (checked against intent §1).

## Impact analysis

How-explore was skipped: the panel shell, section list, Overview, list stores, post search store and migration layout were read directly. Checked on this pass: `package.json` holds no `@dnd-kit` and no `web-push`; `vercel.json` has no `crons`; `public/` holds no service worker; the last migration is `20261206030000_ask_chats.sql`; no `docs/features/*task*` exists.

### Touched modules

| Path | read / write | Why |
| --- | --- | --- |
| `src/lib/admin/sections.ts` | write | `SectionId` and `ADMIN_SECTIONS` gain a `tasks` section (first slice). |
| `src/app/components/admin/AdminPanel.tsx`, `PanelNav.tsx` | write | Mount the Tasks section and its menu entry. |
| `src/app/components/admin/Overview.tsx` | write | Gains the "My tasks" card (`overview-my-tasks-card`). |
| `src/lib/admin/search.ts`, `src/app/components/admin/SearchBar.tsx` | read | Global search lists entries by section; tasks are not asked to join it (non-goals do not name it, intent does not ask), so untouched. |
| `src/lib/admin/access.ts`, `src/lib/auth.ts` | read | Owner decision reused; every new route calls `getPanelState()` first. |
| `src/lib/server/listStore.ts`, `listSql.ts` | read | Reference for the owner-only store pattern; tasks need their own ordering, cascades and copies, so they get their own stores instead of bending the generic list service. |
| `src/lib/server/database.ts`, `sql.ts`, `standin.ts` | write | Tables are created on first use and the Playwright stand-in database must serve the new tables. |
| `src/lib/server/askStore.ts`, `postSearchStore.ts`, `noteParts.ts`, `noteSearchStore.ts` | write (`ask-from-tasks` only) | Tasks join the same search as posts: split, embed, store, match. |
| `src/lib/server/answer.ts`, `src/lib/admin/ask.ts`, `AskPanel.tsx`, `ChatThread.tsx` | write (`ask-from-tasks` only) | A source may now be a task and must open it. |
| `src/app/components/admin/DatePicker.tsx`, `PickerSurface.tsx` | read | Reused for due dates and sprint dates. |
| `src/lib/markdown.ts` | read | Client-safe renderer reused for the task description. |
| `src/lib/admin/imageUsage.ts`, `src/lib/server/imageUsageStore.ts` | read | Confirm that tasks hold no images (they do not), so untouched. |
| `src/app/globals.css` (admin token block) | write | A fixed set of tag colour tokens (intent §8). |
| `vercel.json` | write (`send-the-daily-task-reminder`) | Adds `crons` (one job, `0 0 * * *` UTC). Invariant 2 says this file holds the build command and the `/rss.xml` header; the slice amends that sentence. |
| `package.json` | write | `@dnd-kit/core`, `@dnd-kit/sortable`, `@dnd-kit/utilities` (move slice); `web-push` (reminder slice). |
| `public/` | write (`turn-on-task-reminders`) | One service worker file, registered only by the admin panel. |
| `playwright.config.ts` | write | Stand-ins for push (VAPID and the push service) and the cron secret, per-run values. |
| `CLAUDE.md`, `Reference.md`, `docs/features/OVERVIEW.md` | write | Route table, Content storage, Settings (nine to twelve), invariant 2 and rule 10 amendments, each in the slice that first relies on it. |
| `e2e/*.spec.ts` for the Overview and panel shell | write | The Overview and the section list change; the slices that change them update the tests they break. |

### New surface

New tables, each created by a new file in `supabase/migrations/` (safe to run twice) and on first use from a `src/lib/server/*Sql.ts` file, all with row access through the server only:

- `task_columns` (name, position; later an `is_done` flag).
- `tasks` (column, position, title, description, priority, due date; later `estimate`, `finished_at`, recurrence fields, `sprint_id`, tag ids).
- `task_tags` (name, colour token).
- `task_checklist_items`, `task_notes`, `task_time_entries`, `task_links`: each with a foreign key to `tasks` and `on delete cascade`.
- `task_sprints` (name, start, end).
- `task_search_parts` (the post pattern, no foreign key; orphans are cleaned like `deleteOrphanPostParts`).
- `push_subscriptions` (endpoint and keys of a browser the owner turned reminders on in) and a record of the last reminder day, so a second run on the same Singapore day sends nothing.

New routes, all under `/api/admin/` (no third route family): `/api/admin/tasks/` and one entry point per child list as the slices need (`columns`, `tags`, `checklist`, `notes`, `time`, `sprints`, `links`), `/api/admin/tasks/reminders/` (owner-only subscribe and unsubscribe) and `/api/admin/tasks/remind/` (cron only, `CRON_SECRET`). New screens: the Tasks section (board, task detail, tag manager, sprint switcher and burndown, filters). New settings: `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `CRON_SECRET`. New outside services: browser makers' push services; DeepInfra and Anthropic now also receive task text for Ask.

### Migration risk

No stored data changes shape. Everything is additive: new tables and, in later slices, new columns (`alter table ... add column if not exists`) on `tasks` and `task_columns`, which hold no data from earlier work than this goal. The first slice seeds three columns (To do, In progress, Done) only when `task_columns` is empty. This is the first outbound push message the site sends and the first scheduled job, called out as new infrastructure; both are approved in intent §4. The change to standing rule 10 (task text may leave the site) is owner-ruled in intent §2.4.

### What already covers part of this

- The Ask search, answer service, source lists and the "no course" rule for posts are built (`ask-about-blog-posts`, `ask-several-courses`); `ask-from-tasks` adds a third kind of searched text to them.
- The panel shell, the section list, the Overview cards, the date picker and the Markdown renderer are built and reused.
- Owner-only route checks, table creation on first use, migrations and the stand-in database are an established pattern.

## Slices

Intent lines: **D1..D19** are the §6 definition-of-done lines in order; **C1..C11** are the §5 hard constraints in order (C1 owner-only, C2 nothing public, C3 text sent only for Ask, C4 nothing lost, C5 one reminder a day, C6 one next copy, C7 Singapore days, C8 free plans, C9 no secrets, C10 375 px and themes, C11 visitors see no change). Every slice also serves C1, C2, C9, C10 and C11 for what it adds; only slices that go further list more.

| Slug | Title | User goal | Intent lines served | Scenarios (est.) | Depends on | Needs (intent §4) |
| --- | --- | --- | --- | --- | --- | --- |
| `task-board-columns` | A Tasks section with columns | As the owner, I want a Tasks section with a board of columns I can add, rename and remove, so that I have a place for my to-dos | D1 (columns), D18, D19, C1, C2, C10, C11 | 6 | none | new tables, migration route (§4 data store row) |
| `add-tasks-to-board` | Add and change a task with its main fields | As the owner, I want to add a task with a title, markdown description, priority and due date, and change those fields later, so that I can write down what to do and correct it | D1 (removal refused while tasks remain), D2, C4 | 9 | `task-board-columns` | new tables |
| `delete-a-task` | Delete a task after confirming | As the owner, I want to delete a task after a confirmation, so that finished or mistaken tasks go for good | D12, C4 | 4 | `add-tasks-to-board` | none |
| `tag-tasks` | Tag tasks | As the owner, I want coloured tags I create, rename, recolour and delete and put on tasks, so that I can group them | D2 (tags), D3 | 7 | `add-tasks-to-board` | new tables |
| `move-tasks-between-columns` | Move and reorder tasks | As the owner, I want to drag a task to another column or place, or move it with the keyboard or on-screen controls, so that the board shows where each task is | D4, C4, C10 | 6 | `add-tasks-to-board` | `@dnd-kit` |
| `task-checklists` | Checklists on a task | As the owner, I want a checklist on a task with a done count, so that I can track its steps | D5, C4 | 6 | `add-tasks-to-board` | new tables |
| `task-dated-notes` | Dated notes on a task | As the owner, I want dated notes on a task that I can edit and delete, so that I keep what I learn while working on it | D6, C4 | 6 | `add-tasks-to-board` | new tables |
| `task-time-tracking` | Track time on a task | As the owner, I want to start and stop a timer and add time by hand, so that I know how long a task took | D7, C4 | 7 | `add-tasks-to-board` | new tables |
| `task-estimates-and-points` | Estimate a task in points | As the owner, I want a points estimate per task and the points total per column, so that I see how much work a column holds | D8 | 4 | `add-tasks-to-board` | none |
| `mark-a-done-column` | Mark which column means finished | As the owner, I want to mark a column as the done column so that a task moved there counts as finished, with the date it finished | D11, D14, D9 (supports burndown), C7 | 5 | `move-tasks-between-columns` | none |
| `recurring-tasks` | Repeat a routine task | As the owner, I want a daily, weekly or monthly task to create its next copy when I finish it, so that routine work comes back by itself | D11, C6 | 7 | `add-tasks-to-board`, `tag-tasks`, `task-checklists`, `task-dated-notes`, `task-time-tracking`, `task-estimates-and-points`, `mark-a-done-column` | none |
| `task-sprints` | Plan work in sprints | As the owner, I want sprints with a name and dates, tasks put in them and a board that shows only one sprint, so that I can plan a stretch of work | D9 (sprint, show only that sprint) | 6 | `add-tasks-to-board` | new tables |
| `sprint-burndown` | See a sprint's burndown | As the owner, I want a burndown chart of what is left over a sprint's days, so that I can see if the sprint is on track | D9 (burndown), C7 | 5 | `task-sprints`, `task-estimates-and-points`, `mark-a-done-column` | `recharts` (intent §4) |
| `link-tasks-to-notes-and-posts` | Link a task to notes and posts | As the owner, I want to link a task to study notes and posts (drafts too) and open each from the task, so that the source of the work is one click away | D10, C4 | 6 | `add-tasks-to-board` | new tables |
| `show-overdue-tasks` | Show what is overdue and due today | As the owner, I want a task whose Singapore due day has passed to show as overdue, so that I see what I am late on | D15, C7 | 5 | `add-tasks-to-board`, `mark-a-done-column` | none |
| `filter-the-board` | Filter the board | As the owner, I want to filter by tag, priority, overdue and text, combined and cleared, so that I can focus | D13 | 6 | `tag-tasks`, `show-overdue-tasks` | none |
| `overview-my-tasks-card` | My tasks on the Overview | As the owner, I want a "My tasks" card on the Overview with overdue, due this week and in-progress tasks that opens the board, so that I start the day knowing what needs me | D14, C7 | 5 | `show-overdue-tasks`, `mark-a-done-column` | none |
| `turn-on-task-reminders` | Turn reminders on or off in this browser | As the owner, I want to turn reminders on or off for the browser I am using, so that I choose where I am reminded | D16 (turn on and off), C1 | 6 | `task-board-columns` | `VAPID_PUBLIC_KEY`, new table, service worker file |
| `send-the-daily-task-reminder` | Get one reminder at 08:00 | As the owner, I want one browser notification at 08:00 Singapore time when a task is overdue or due that day, so that I do not miss it | D16 (the reminder, the refused request), C5, C7, C8 | 7 | `turn-on-task-reminders`, `show-overdue-tasks` | `web-push`, `VAPID_PRIVATE_KEY`, `CRON_SECRET`, Vercel Cron, cron route |
| `ask-from-tasks` | Ask about my tasks | As the owner, I want Ask to answer from my task text and list the task as a source that opens it, so that I can ask what I was doing and why | D17, C3 | 7 | `add-tasks-to-board`, `task-checklists`, `task-dated-notes` | DeepInfra and Anthropic receive task text, new table |

## Run order

Dependency order, earliest first, appended after row 61 of the `CLAUDE.md` order table.

| # | Slug | Why here | Status |
| --- | --- | --- | --- |
| 1 | `task-board-columns` | The section, its menu entry, the owner-only route pattern and the first tables; every other slice sits inside it | pending |
| 2 | `add-tasks-to-board` | Tasks must exist before anything attaches to them; also makes "a column holding tasks cannot be removed" testable | pending |
| 3 | `delete-a-task` | Early on purpose: every later child table must cascade on delete, so the delete exists to prove it | pending |
| 4 | `tag-tasks` | Needed by the filters and carried on a recurring copy | pending |
| 5 | `move-tasks-between-columns` | Brings the one drag-and-drop dependency; the done column and sprints build on moving | pending |
| 6 | `task-checklists` | Needed by recurring copies (items unticked) and Ask | pending |
| 7 | `task-dated-notes` | Needed by Ask; a recurring copy must not carry them | pending |
| 8 | `task-time-tracking` | Independent of the rest; a recurring copy must not carry its time | pending |
| 9 | `task-estimates-and-points` | The burndown counts points | pending |
| 10 | `mark-a-done-column` | Finished state is needed by recurring, overdue, burndown and the Overview | pending |
| 11 | `recurring-tasks` | Needs finished state, checklist and tags to copy | pending |
| 12 | `task-sprints` | Needs tasks and a board to filter | pending |
| 13 | `sprint-burndown` | Needs sprints, points and finished state | pending |
| 14 | `link-tasks-to-notes-and-posts` | Reads study notes and posts; independent of the others | pending |
| 15 | `show-overdue-tasks` | Introduces the Singapore day helper that the filter, card and reminder reuse; excludes finished tasks | pending |
| 16 | `filter-the-board` | Needs tags and overdue | pending |
| 17 | `overview-my-tasks-card` | Needs overdue, due this week and finished state | pending |
| 18 | `turn-on-task-reminders` | Carries the service worker, the push key and the subscriptions; the sender needs a subscription to send to | pending |
| 19 | `send-the-daily-task-reminder` | Needs subscriptions and the Singapore due-day rule; carries the cron and `web-push` | pending |
| 20 | `ask-from-tasks` | Last, because task text is only complete once checklists and notes exist, and it amends rule 10 | pending |

## Coverage of the intent

| Intent line (§5 constraint or §6 definition of done) | Slice(s) |
| --- | --- |
| D1 Tasks section, add, rename, remove column; removal refused while tasks remain | `task-board-columns`, `add-tasks-to-board` |
| D2 Add a task with title, markdown description, priority, due date, tags; survives reload | `add-tasks-to-board`, `tag-tasks` |
| D3 Tags created, renamed, recoloured, deleted; a deleted tag leaves every task | `tag-tasks` |
| D4 Move and reorder by drag, keyboard or on-screen controls at 375 px; survives reload | `move-tasks-between-columns` |
| D5 Checklist items with a done count | `task-checklists` |
| D6 Dated notes, newest or oldest first consistently | `task-dated-notes` |
| D7 Timer, manual time, total after reload | `task-time-tracking` |
| D8 Points estimate and total per column | `task-estimates-and-points` |
| D9 Sprints, show one sprint, burndown | `task-sprints`, `sprint-burndown` (with `mark-a-done-column`, `task-estimates-and-points`) |
| D10 Links to notes and posts, each opens the original | `link-tasks-to-notes-and-posts` |
| D11 Recurring creates exactly one next copy; non-recurring none | `mark-a-done-column`, `recurring-tasks` |
| D12 Delete asks for confirmation, removes everything attached, cancel changes nothing | `delete-a-task` (every child slice repeats the cascade) |
| D13 Filters by tag, priority, overdue, text; combined and cleared | `filter-the-board` |
| D14 Overview "My tasks" card opens the board | `overview-my-tasks-card` |
| D15 Due yesterday in Singapore is overdue; due today is not | `show-overdue-tasks` |
| D16 Turn reminders on and off; one notification when due; nothing when not; refused without `CRON_SECRET` | `turn-on-task-reminders`, `send-the-daily-task-reminder` |
| D17 Ask from tasks, listed as a source that opens it; a course question never uses tasks | `ask-from-tasks` |
| D18 Every task route refuses without sign-in; no public page, feed or sitemap holds a task title | every slice (its own routes); `task-board-columns` adds the public-absence check; `/agentic-accept` checks all routes and the public pages |
| D19 375 px, light and dark | every slice (its own screens); `/agentic-accept` checks the whole board |
| C1 Owner-only | every slice with a route |
| C2 Nothing public, no board, drag-and-drop, push or service-worker code on public pages | `task-board-columns` (section loaded by the panel only), `move-tasks-between-columns`, `turn-on-task-reminders` (service worker registered only by the panel) |
| C3 Task text leaves only for Ask, only for a no-course question; other fields never | `ask-from-tasks` |
| C4 Nothing lost without a confirmed delete; a failed save keeps input and says so; a column with tasks is refused | `add-tasks-to-board`, `delete-a-task`, and each child slice's failed-save scenario |
| C5 At most one reminder a day; none when nothing due; only the scheduler with the secret; only opted-in browsers | `turn-on-task-reminders`, `send-the-daily-task-reminder` |
| C6 Exactly one next copy per finish, even on two clicks or two tabs | `recurring-tasks` |
| C7 Singapore days | `show-overdue-tasks`, `overview-my-tasks-card`, `send-the-daily-task-reminder`, `sprint-burndown` |
| C8 No paid service, free plans | `send-the-daily-task-reminder` (one daily cron, Hobby), `turn-on-task-reminders`; no other slice adds a service |
| C9 No secret value or owner email committed, shown or logged | every slice that reads a setting (`turn-on-task-reminders`, `send-the-daily-task-reminder`, `ask-from-tasks`) |
| C10 375 px and both themes | every slice |
| C11 Visitors see no change | `task-board-columns` onward, checked by `/agentic-accept` |

## Decisions

1. [auto] Task storage: its own stores and routes per list (`tasks`, columns, tags, checklist, notes, time, sprints, links) rather than the generic `createListService`. Why: tasks need ordering across columns, cascade deletes and one-click copies, which the generic list service does not model.
2. [auto] One route per child list under `/api/admin/tasks/…`: each new route file is under `src/app/api/admin/`, so the mechanical gate allows it; the owner check comes before the body and any database call.
3. [auto] Default columns: the first use seeds To do, In progress and Done when `task_columns` is empty. Why: an empty board with no column is a dead start. The owner can rename or remove them.
4. [auto] The done column is a flag (`is_done`) on a column that the owner sets (intent §8 offered this). `mark-a-done-column` marks the seeded "Done" column when it exists and none is marked. At most one column carries the flag. A task moved into it gets `finished_at`; moved out, `finished_at` is cleared.
5. [auto] A finished task is never overdue, never counted as due, and never named in a reminder. Why: the owner finished it; intent §6 D15 and D16 are about work still to do.
6. [auto] "In progress" on the Overview is every unfinished task in a column that is neither the first nor the done column. Why: the intent names the count but not the rule; position-based needs no new setting.
7. [auto] "Due this week" is today through the next 6 days in Singapore time, unfinished tasks only.
8. [auto] Recurring next copy: due date is the old due date plus one day, week or month (month-end clamped); with no due date, the finish day in Singapore plus the period. The copy lands at the bottom of the first column. The task keeps a `next_copy_id`, so finishing, undoing and finishing again never makes a second copy; the copy is made in the same transaction that sets `finished_at`, guarded by `finished_at is null`, so two clicks or two tabs make one (C6).
9. [auto] Tag link storage: tags are a `task_tags` table and each task holds its tag ids in one column, removed from every task in the same statement as the tag delete. Why: one place to keep the rule "a deleted tag disappears from every task". This is the one slice that touches a table and a column; accepted because neither half can be acted out alone (sizing test 4).
10. [auto] Tag colours are a fixed set of token names (for example `tag-1` … `tag-8`) added to the admin token block in `globals.css`, light and dark; the database holds the token name only (intent §8).
11. [auto] Priority is one of Low, Medium, High, Urgent, default Medium. Description is markdown rendered with `@/lib/markdown`, which is client-safe.
12. [auto] Due dates and sprint dates are calendar dates (`YYYY-MM-DD`) formatted with `timeZone: "UTC"` (invariant 4); "today" is computed once in a single helper for `Asia/Singapore` and reused everywhere (overdue, Overview, burndown, reminder).
13. [auto] A running timer is a time entry with a start time and no end, kept on the server so it survives a reload; one timer may run per task. Stopping saves the end; a manual entry is minutes plus a date. A timer left running is shown as running, never auto-stopped or dropped (C4).
14. [auto] Notes on a task show newest first everywhere (D6 asks for one consistent order); each note keeps its created date and an edited marker.
15. [auto] Estimates are whole non-negative numbers of points, optional. A column's total counts tasks without an estimate as zero.
16. [human: intent §4] Burndown is drawn with the `recharts` library (approved after discovery), one point per Singapore day from the sprint's start to its end: points not yet finished at the end of that day against an ideal line, styled with the admin tokens and loaded by the panel only. [auto] Tasks without an estimate count as 1 point on the burndown only, so a sprint with no estimates still shows a line.
17. [auto] A task is in at most one sprint (a nullable `sprint_id`). Deleting a sprint asks for confirmation and takes its tasks out of the sprint, never deletes them (C4). Sprints are not pre-seeded.
18. [auto] A link stores the kind (note or post) and the note id or post slug. If the original is later deleted, the link shows as "no longer available" and is not dropped silently; the owner removes it. Links are one way; the note or post shows no back link (non-goal).
19. [auto] Filters are applied in the browser on the loaded board and are not stored: combined with AND, with a visible count and a clear button.
20. [auto] The cron runs `0 0 * * *` UTC, calling a route under `/api/admin/` at its slashed address. The route accepts only `Authorization: Bearer <CRON_SECRET>` and compares in constant time; it does not read the owner session. It stores the last Singapore day sent and refuses to send twice for the same day, so a retry or a manual call the same morning sends nothing. With `CRON_SECRET` or the VAPID keys unset, reminders are off and the route answers without sending.
21. [auto] A reminder holds the titles of up to 5 tasks, how many more there are, their due dates and one link to the board, and nothing else (intent §2.4). A subscription the push service reports gone (404 or 410) is removed.
22. [auto] The service worker lives at `public/sw.js`, is registered only by the Tasks section after the owner turns reminders on, never by a public page or layout, and handles only `push` and `notificationclick`. It caches nothing.
23. [auto] Turning reminders on asks the browser for notification permission first; if the browser blocks it, the toggle stays off and says why. On an iPhone browser the toggle is hidden or disabled with a line saying it is not supported (non-goal), not an error.
24. [auto] Ask: the text of a task (title, description, checklist items, notes) is cut and embedded the way post text is, into `task_search_parts` with a fingerprint, set up at question time for a question that names no course, and counted only while the fingerprint matches. A source of kind task opens that task in the panel. A question that picks any course never reads tasks.
25. [auto] Tasks are not part of Publish, the "not live" list, the sitemap or the feeds, and get no version history (intent §3, §8). They are not added to the panel's global search (not asked for).
26. [auto] Standing docs are amended by the slice that first relies on each fact: `task-board-columns` (route table, Content storage, Reference.md, the section list), `turn-on-task-reminders` (settings, service worker), `send-the-daily-task-reminder` (settings now twelve, invariant 2's `vercel.json` sentence, cron), `ask-from-tasks` (OVERVIEW §2 rule 10 and the Content storage paragraph). This follows intent §4's last row.
27. [auto] Tests: each slice carries its own `e2e/<slug>.spec.ts`; push and the cron are tested against a stand-in push service with per-run values, never real keys, and no real browser push is sent in CI.
28. [human: intent §2.4] Task text, and only task text, may be sent to DeepInfra and Anthropic, only for a question that names no course. This amends `OVERVIEW.md` §2 rule 10 for task text only.
29. [human: intent §3, §5] No assignees, sharing, second account, email or text reminders, iPhone push, other schedule, back links, task data on any public page, Publish flow or import.

## Human-only

- Generate the push key pair once and set `VAPID_PUBLIC_KEY` and `VAPID_PRIVATE_KEY` in Vercel for Production and SIT.
- Choose a long random value and set `CRON_SECRET` in Vercel for Production and SIT.
- After the first deploy, turn reminders on in the browser(s) you want, allow notifications when the browser asks, and confirm a real reminder arrives at 08:00 Singapore time.
- Check in the Vercel dashboard that the daily cron job is listed and the project stays on the free plan.
- Merge the pull request into `develop`, check SIT, then promote to production.

## Rejected splits

- **One slice per table or per layer** (columns store, tasks store, board screen): fails "no foundation slice"; each slice instead adds a thing the owner can do.
- **Columns and tasks in one slice**: two tables and about 13 scenarios, and the board is demonstrable with columns alone. Kept apart; the refusal to remove a column holding tasks moved to `add-tasks-to-board`, where it can first happen.
- **Recurring and the done column in one slice**: three new columns and two behaviours; finished state alone is demonstrable and is reused by the burndown, overdue and Overview, so it was split out.
- **Sprints and burndown in one slice**: sprint planning stands alone and is useful first; the chart needs points and finished state, which come later.
- **Reminders in one slice** (toggle, service worker, cron, sender): fails sizing tests 2 and 4. Split into turning reminders on (the owner can see the toggle and its state, the subscription is stored) and sending the reminder.
- **Time and estimate in one slice**: different tables and different rules; kept apart.
- **Tags folded into add-tasks**: tags have their own manager, colours and cascade delete, over seven scenarios on their own.
- **A separate "cross-cutting access and 375 px" slice**: not something the owner can act out; carried by every slice and checked by `/agentic-accept`.
- **Tasks in global search and in Publish**: not asked for, and Publish is a non-goal.

## Open findings

- The owner approved `recharts` for the burndown after discovery (intent §4); Decision 16 and `sprint-burndown` were updated to match.
- The owner restated that editing existing tasks is required; it is covered by `add-tasks-to-board` and is now an explicit intent §6 line.
- Invariant 2 in `CLAUDE.md` says `vercel.json` holds the build command and the `/rss.xml` content type; adding `crons` makes that sentence false, and `send-the-daily-task-reminder` amends it (intent §4, last two rows allow the cron and the cron route).
- The mechanical gate permits new files under `src/app/api/admin/` and `package.json`, `vercel.json` and `public/` edits only where the slice's Step says so; the slices that touch them (`turn-on-task-reminders`, `send-the-daily-task-reminder`, `move-tasks-between-columns`) should name those paths in their stories so the gate does not reject them.
- `tag-tasks` touches a table and a column (Decision 9), the one place the "at most one" sizing test is exceeded; accepted, not a gap.
- Coverage review (`.run-logs/task-board/discover-review.md`), non-blocking, carried to the pull request:
  - The Singapore-day helper is introduced at `show-overdue-tasks` (#15), after earlier slices that mention due dates; those slices must not compute "overdue" themselves.
  - Hard constraints C8 and C9 and definition-of-done line D19 have no behavioural scenario; they are checked by the build, the gate and the feature reviews rather than an e2e test.
  - One scenario title names a route; the business-language rule asks for it to be reworded at spec time.
  - Two of the new tables are not named word for word in intent §4's table list; they hold data of the kinds §4 approves and are treated as covered by it.
  - Marking as done a column that already holds a recurring task creates no copy; only finishing a task (moving it into the done column) does.
- The 13 blocking-finding fixes were applied once by fresh authors and not reviewed again (one review round, by rule).
