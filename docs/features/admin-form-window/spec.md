# Create And Edit Forms In A Window — Feature Specification

> Story: [story.md](story.md). Impact: [impact.md](impact.md). Design: docs/requirements/admin-panel-redesign-design.md.
> Version 7 · 2026-12-21

## 1. Scenarios

The story's Gherkin is not copied; each scenario is named with its test rows.

| Scenario (story.md) | Test rows |
| --- | --- |
| Owner adds a task in a window | E2E-01, E2E-02, E2E-03 |
| Owner changes a list entry in a window with its saved values filled in | E2E-10, E2E-11 |
| The window opens as a bottom sheet on a phone | E2E-04, E2E-16 |
| Owner taps outside the window with typed text | E2E-12 |
| Owner cancels with unsaved text | E2E-05, E2E-06, E2E-07 |
| A failed save keeps the window and everything typed | E2E-20 |
| A required field is left empty | E2E-19 |
| Owner presses Save twice in quick succession | E2E-08, E2E-09 |

Further rows prove the same behaviour in each other form: E2E-13 (note), E2E-14 (task tags), E2E-15 (subscription tags), E2E-17 (income), E2E-18 (subscription change), E2E-21 (amount), E2E-22 (Blog posts), E2E-23 ([guard] the request is unchanged).

## 2. Decisions

- D1 — About 45 existing spec references are updated to open a form's window first or to read "Save <thing>"; every assertion stays, none is deleted, skipped or loosened. [human: intent §4]
- D2 — A press on the scrim never closes a window, with or without typed text; Close, Cancel and Escape do, asking first only when a field differs from its value when the window opened. [human: intent §2.4]
- D3 — A failed save keeps the window open with every field as typed, shows one error message through the form's existing error component (`ErrorMessage`, `FieldError` or `Notice kind=alert`) and leaves Save enabled. [human: intent §2.4]
- D4 — The window is built on `TaskModal` and the bottom sheet under 640 px is CSS in `taskBoard.module.css`; no dialog package is added. [human: intent §8]
- D5 — "Every form" is the create and change forms of task, column, tag (task tags, subscription tags), note, list entry (Experience, Projects, Certifications, Tech stack, Blog posts), subscription, income, spending amount, repayment and spending card; Profile, search boxes, the Assistant box, and the task details' notes, checklist, time and links stay inline. [auto]
- D6 — The change form of a task stays in the opened task's dialog (already a window); only its Save reads "Save task". Its tag editor and delete confirmation are unchanged. [auto]
- D7 — Confirmations (delete, remove column, Confirm delete tag/card/repayment) and list rows stay inline; only create and change forms move. The tag, card and repayment areas keep their lists on the page and open their form in a window. [auto]
- D8 — Triggers: `addLabel(thing)` ("Add <word>") is the visible text of each add button this slice touches (so "New tag" becomes "Add tag", "New card" "Add card", "New post" "Add post", "Add entry" stays). Certifications and Tech stack keep their own "Add certification" and "Add category". Change triggers keep today's words (Edit, Rename, Change). [auto]
- D9 — Window titles (also the dialog's accessible name): add `Add task`, `Add column`, `Add tag`, `Add entry` (Blog posts `Add post`), `Add note`, `Add subscription`, `Add card`, `Add repayment`; change `Edit task`, `Rename column`, `Edit tag`, `Rename tag`, `Edit entry` (Blog `Edit post`), `Edit note`, `Edit subscription`, `Rename card`, `Change repayment`; `Monthly income`; `Amount for <name>`. A task's change dialog keeps its accessible name (the task's title) and its h4 "Change task". [auto]
- D10 — Spending amounts: each Cash or card row shows its saved amount and a `Record amount for <name>` button (visible text "Record amount") that opens a window with one amount field; the inline input and "Save amount for <name>" button go. Income: the box shows the amount and a `Set income` (none yet) or `Change income` button that opens the window; the always-open form goes. Add repayment: an `Add repayment` button opens the window; the always-open form goes. [auto]
- D11 — Size: list entries and notes are `wide`; everything else `narrow`. [auto]
- D12 — While a window is open its message is the only one shown for that save: a host renders its page-level notice only when no window is open, so one failed save shows one alert. [auto]
- D13 — The Blog posts form keeps its Preview toggle inside the window; while previewing, the foot (Save, Cancel) is hidden (`hideActions`), as `hideFormActions` hides the inline buttons today. [auto]
- D14 — A host that already tracks unsaved text (ListEditor, NotesEditor) passes it as `dirty` and stops calling `reportDirty`; a small form (task, column, tag, card, repayment, amount, income, subscription) reports `dirty` to its host through an `onDirtyChange` prop or compares in the host; dirty means any field value differs from the initial values the form was given on open (a new task's active-sprint default counts as initial). FormWindow is then the only reporter. [auto]
- D15 — Saved-version history, autosave and the history panel of a list entry or note stay inside the window body exactly as today; Edit of a list entry autosaves while the window is open. [auto]
- D16 — This slice adds no read: every window opens over data already loaded, so no load, retry or stale-read rule is added; the existing load failures (ListEditor, notes, subscriptions, spending) and their recovery are untouched. [auto]
- D17 — Not narrowing: the sub-topics list, history toggle, payment choice and date/month pickers all remain reachable inside the window. [auto]

## 3. Contract

### Shared pieces

- `src/lib/admin/formWords.ts` (new, no imports, B12): `FormThing = "task" | "column" | "tag" | "note" | "entry" | "post" | "subscription" | "income" | "amount" | "repayment" | "card"`; `FORM_THINGS: Record<FormThing, string>` (each key's word is the key itself); `saveLabel(thing)` → `Save <word>`; `addLabel(thing)` → `Add <word>`; `CANCEL_LABEL = "Cancel"`.
- `src/app/components/admin/FormWindow.tsx` (new): `FormWindow(props: { title: string; thing: FormThing; formId: string; dirty: boolean; busy: boolean; size?: "wide" | "narrow"; hideActions?: boolean; onClose: () => void; children: React.ReactNode })`. Renders `TaskModal` with `canDismiss={false}` and `onEscape`; a head (title as `h3`, Close button `aria-label="Close"`); a scrolling body; a foot with `<button type="submit" form={formId}>` `saveLabel(thing)` (`buttonProps("primary")`, `disabled={busy}`) and a `CANCEL_LABEL` button (`buttonProps("secondary")`). Close, Cancel and Escape call `useLeaveGuard().confirmLeave(onClose)`; `reportDirty(dirty)` while mounted, `reportDirty(false)` on unmount. The form inside keeps its own `<form id={formId}>`, `onSubmit`, checks and `ErrorMessage`; a successful save closes the window by the host's state.
- `TaskModal` gains optional `onEscape?: () => void`: when given, Escape anywhere in the dialog (text fields included) calls it with `preventDefault` and nothing else; without it behaviour is unchanged. It also gains optional `sheet?: boolean` (`FormWindow` passes `true`): it sets `data-sheet="true"` on the scrim and the dialog and does nothing else.
- Phone sheet: in `taskBoard.module.css`, under `@media (max-width: 40rem)` (the one breakpoint), new rules scoped to `[data-sheet="true"]` make a `FormWindow` a sheet: scrim aligns to the bottom, dialog full width, `max-height: 92dvh`, rounded top corners only, the foot pinned at the bottom, no sideways scroll. The existing full-screen `.scrim`/`.modal` rules of that block stay as they are: the opened task keeps its full-screen phone layout (the locked `task-detail-modal` E2E-06 asserts the full viewport height), and a sheet rule never applies to it. [auto]
- Reused as they are: `useLockedAction` (`useTaskBoard`, `useTaskDetailData`), `LeaveGuardProvider`/`useLeaveGuard`, `ErrorMessage`, `Notice`, `buttonProps`, `LIST_MESSAGES.cancel`, `LEAVE_MESSAGES` ("Leave without saving?", "Stay", "Leave without saving").

### Visible text

Save buttons (exact): `Save task`, `Save column`, `Save tag`, `Save entry`, `Save post`, `Save note`, `Save subscription`, `Save income`, `Save amount`, `Save repayment`, `Save card`; every foot also `Cancel`. The old inline `Save`, `Save amount for <name>` buttons are removed. Messages are unchanged (card name missing: "Give the card a name."; task title and the others from their modules).

### Client-work shapes

State of the window lives in React: the host's `open` state decides whether `FormWindow` renders. Use `TaskModal`'s scrim handler; never close on a press outside, never add a `document` listener or capture to detect one, never patch `history`, never move or hide DOM by hand, never keep a module-level variable of the open window. A lane gets no `transform`, `filter` or `contain` (B-rule of the design); the window is a fixed overlay rendered where its host renders it.

### Must not

No route, store, field, stored value, request body or check changes (intent §5); no dependency; no `dark:` or raw colour; no change to the sign-in card or public files. Each window's form keeps its existing check and lock: a second press while a save is in flight sends nothing.

## 4. Test rows

All rows are `e2e` in `e2e/admin-form-window.spec.ts`, signed in as owner against the stand-ins; `Start` states data.

| ID | Scenario | Method | Start | Action | Expected |
| --- | --- | --- | --- | --- | --- |
| E2E-01 | Owner adds a task in a window | e2e | Tasks board, column "To do", no tasks, 1440 px | Click "Add task" in the column | Dialog "Add task" open with buttons "Save task" and "Cancel"; no `form` exists in the column outside the dialog |
| E2E-02 | Owner adds a task in a window | e2e | Window of E-01 open | Type "Pay rent" in Title, click "Save task" | Dialog gone; the "To do" column lists one card "Pay rent"; the page holds no `form` except the panel's sign-out form |
| E2E-03 | Owner adds a task in a window | e2e | Board with column "Done" | Click "Add column", type "Review", click "Save column"; then click "Rename" on "Review", clear and type "Checked", click "Save column" | Dialogs "Add column" and "Rename column" close each time; a column "Checked" exists and "Review" does not |
| E2E-04 | The window opens as a bottom sheet | e2e | Tasks board at 390x844 | Click "Add task" | Dialog width 390, its bottom edge at 844, its top below 0; `document.documentElement.scrollWidth` is 390; "Save task" and "Cancel" are inside the viewport |
| E2E-05 | Owner cancels with unsaved text | e2e | "Add tag" window of the board's Manage tags open, "urgent" typed | Click "Cancel" | Dialog "Leave without saving?" shows "Stay" and "Leave without saving" |
| E2E-06 | Owner cancels with unsaved text | e2e | State of E-05 prompt open | Click "Stay"; then Cancel again and click "Leave without saving" | After "Stay" the window is open with "urgent" in Tag name; after leave it is gone and the tag list has no "urgent" |
| E2E-07 | Owner cancels with unsaved text | e2e | "Add task" window, nothing typed; then again with "Pay rent" typed | Press Escape each time | First: window closes at once, no prompt. Second: the prompt shows; Escape on the prompt keeps the window and "Pay rent" |
| E2E-08 | Owner presses Save twice | e2e | "Add task" window, Title "Pay rent" | Double-click "Save task" (two clicks within 50 ms); count POSTs to `/api/admin/tasks/` | Exactly one POST; one card "Pay rent" on the board |
| E2E-09 | Owner presses Save twice | e2e | "Add subscription" window filled (Name "Netflix", Price "15.90", Renewal day "5") | Double-click "Save subscription"; count POSTs to `/api/admin/subscriptions/` | Exactly one POST; one row "Netflix" |
| E2E-10 | Owner changes a list entry | e2e | Experience list with an entry titled "Backend engineer" (company "Acme") | Click that row's "Edit" | Dialog "Edit entry" shows Title field value "Backend engineer" and the saved company "Acme"; the list table is still visible; the page holds no `form` outside the dialog except the panel's sign-out form (as E2E-02) |
| E2E-11 | Owner changes a list entry | e2e | Window of E-10, "Save entry" and "Cancel" present | Change title to "Staff engineer", click "Save entry" | Dialog closes, the row reads "Staff engineer"; the stored title is "Staff engineer" |
| E2E-12 | Owner taps outside the window | e2e | Knowledge base, "Add note" window, Title "Week 3 revision" typed | Click the scrim at (5, 5); then tap it with touch at 390 px | Dialog still open both times; Title reads "Week 3 revision"; no prompt appears |
| E2E-13 | Owner changes a list entry in a window with its saved values filled in | e2e | Knowledge base with a saved note "Calculus" under course "Maths" | Open it from the list; then click "Cancel"; then click "Add note" | Dialog "Edit note" shows Title "Calculus", Course "Maths" and "Save note" while the notes list stays visible; Cancel closes with no prompt; the "Add note" dialog also shows "Save note" |
| E2E-14 | Owner adds a task in a window | e2e | Board "Manage tags" open | Click "Add tag", type "urgent", click "Save tag"; then "Edit tag urgent", set "urgent!" and click "Save tag" | Tag "urgent" appears then reads "urgent!"; each dialog closes; the page holds no tag form |
| E2E-15 | Owner adds a task in a window | e2e | Subscriptions section, tags area, no tags | Click "Add tag", type "bills", click "Save tag"; then "Rename tag bills", type "bills2", "Save tag" | Tag "bills" appears, then "bills2"; dialogs close; no form inline |
| E2E-16 | The window opens as a bottom sheet | e2e | Subscriptions at 390x844, touch enabled | Tap "Add subscription"; tap "Cancel" | Dialog "Add subscription" has bottom 844 and width 390; "Save subscription" and "Cancel" are tappable; after Cancel with nothing typed the dialog is gone; `scrollWidth` of the page 390 |
| E2E-17 | Owner adds a task in a window | e2e | Subscriptions, no income | Click "Set income", type "3000", pick USD in the "Currency" select, click "Save income" | Dialog closes; the box reads USD 3,000.00 and now offers "Change income"; no income form on the page |
| E2E-18 | Owner changes a list entry | e2e | One subscription "Netflix" | Click the row's "Edit" button (aria-label "Edit Netflix"), change Price to "17.00", click "Save subscription" | Dialog "Edit subscription" showed Name "Netflix" and Price "15.90" first; it closes and the row shows 17.00 |
| E2E-19 | A required field is left empty | e2e | Subscriptions cards area, "Add card" window | Leave Card name empty, click "Save card" | Window stays open; one alert "Give the card a name."; no POST to `/api/admin/subscriptions/cards/` |
| E2E-20 | A failed save keeps the window | e2e | "Add repayment" window with Note "Lunch", Amount "12.50", Paid on Cash, month "Jun 2026"; `page.route` answers the first POST to `/api/admin/subscriptions/spending-offsets/` with status 500, then continues | Click "Save repayment" | Window open with the same four values; exactly one `role=alert` in the whole page, styled as the shared error; "Save repayment" enabled; after the route answers normally a second click saves and closes the window |
| E2E-21 | Owner adds a task in a window | e2e | Cash row in Monthly spending | Click "Record amount for Cash", type "40", click "Save amount" | Window closes; the row's saved amount reads 40.00 |
| E2E-22 | Owner changes a list entry | e2e | Blog posts list with a published post "Hello" with tag "intro" | Click "Add post"; then Edit "Hello", click Preview | "Add post" shows "Save post"; in Edit the Preview hides "Save post" and "Cancel", Back shows them again |
| E2E-23 | Owner adds a task in a window | e2e | Add task via window with Title "Pay rent", Priority default | Capture the POST body to `/api/admin/tasks/` | Body keys and values equal those the inline form sent (title "Pay rent", description "", priority "medium", due date null, points null, no repeats, no sprint) — **[guard]** |

Titles of tests start with their id; E2E-23 is titled `[guard]`.

## 8. Steps

### Step 1 — The window, the words table and the board's add-task form

- **Tests:** E2E-01, E2E-02, E2E-04, E2E-07, E2E-08, E2E-23
- **Depends on:** none
- **Files:**
  - add `src/app/components/admin/FormWindow.tsx`
  - add `src/lib/admin/formWords.ts`
  - change `src/app/components/admin/TaskModal.tsx`
  - change `src/app/components/admin/taskBoard.module.css`
  - change `src/app/components/admin/BoardColumn.tsx`
  - change `src/app/components/admin/TaskForm.tsx`
  - add `e2e/admin-form-window.spec.ts`
  - change `e2e/add-tasks-to-board.spec.ts`
  - change `e2e/task-detail-modal.spec.ts`
  - change `e2e/task-estimates-and-points.spec.ts`
  - change `e2e/task-sprints.spec.ts`
  - change `e2e/task-links.spec.ts`
  - change `e2e/mark-a-done-column.spec.ts`
  - change `e2e/recurring-tasks.spec.ts`
  - change `e2e/filter-the-board.spec.ts`
  - change `e2e/show-overdue-tasks.spec.ts`
  - change `e2e/delete-a-task.spec.ts`
  - change `e2e/move-tasks-between-columns.spec.ts`
  - change `e2e/tag-tasks.spec.ts`
  - change `e2e/task-checklists.spec.ts`
  - change `e2e/task-dated-notes.spec.ts`
  - change `e2e/task-time-tracking.spec.ts`
  - change `e2e/ask-from-tasks.spec.ts`
  - change `e2e/admin-type-and-status-styles.spec.ts`
  - Note: the e2e changes above are test data only: open the window first, read "Save task".
- **Risk:** low — look and placement only; every request, check and lock is the board's own.
- **Verify:**
  - `npx playwright test e2e/admin-form-window.spec.ts -g "E2E-01|E2E-02|E2E-04|E2E-07|E2E-08|E2E-23"` → 6 passed
  - `npx playwright test e2e/add-tasks-to-board.spec.ts e2e/task-detail-modal.spec.ts e2e/task-estimates-and-points.spec.ts e2e/task-sprints.spec.ts e2e/mark-a-done-column.spec.ts e2e/recurring-tasks.spec.ts e2e/tag-tasks.spec.ts e2e/task-dated-notes.spec.ts e2e/admin-panel-redesign-design.spec.ts --workers=1` → all passed
- **Stop-if:** the add-task dialog's bounding box differs from the viewport (1440x900, or the 390x844 sheet geometry) while no column is being dragged, because `ColumnItem` or `.column` in `taskBoard.module.css` gives a `transform`, `filter` or `contain` that traps the fixed window; or `TaskModal` has an importer other than `BoardColumn` and `FormWindow` (B1); or `e2e/task-detail-modal.spec.ts` fails (the opened task's phone layout is unchanged).
- **Notes:** Build `FormWindow` once here; every later Step only wraps its form in it. This Step hosts the add-task window in `BoardColumn` (the rename-column window is Step 2). `TaskForm` takes an optional `formId` and `onDirtyChange`; with a `formId` it renders no action buttons (the foot has them) and its button without one reads `saveLabel("task")`. Dirty means any field value differs from the initial values the form was given on open; a new task's active-sprint default counts as initial. The sheet rules of the Contract are added beside the existing `@media (max-width: 40rem)` `.scrim`/`.modal` rules and scoped by `data-sheet` (`TaskModal` gets a `sheet` prop, passed by `FormWindow`); the existing rules and the opened task's full-screen layout are not edited. E2E-23 expects `points: null`, as `toTaskValues` already sends. `recurring-tasks` E2E-08 at 375 px opens "Add task" first (test data only) and is run in Verify. Before this Step all old inline `Save`/`New task` words in task specs change to the new ones.

### Step 2 — Column windows

- **Tests:** E2E-03
- **Depends on:** Step 1
- **Files:**
  - change `src/app/components/admin/TaskBoard.tsx`
  - change `src/app/components/admin/NameForm.tsx`
  - change `src/app/components/admin/TaskPanel.tsx`
  - change `src/app/components/admin/BoardColumn.tsx`
  - change `src/app/components/admin/FormWindow.tsx`
  - change `e2e/admin-form-window.spec.ts`
  - change `e2e/task-board-columns.spec.ts`
  - change `e2e/task-board-acceptance.spec.ts`
  - Note: the e2e changes above are test data only: open the window first, read "Save column".
- **Risk:** low — the column checks and requests are the board's own.
- **Verify:**
  - `npx playwright test e2e/admin-form-window.spec.ts -g "E2E-03"` → 1 passed
  - `npx playwright test e2e/task-board-columns.spec.ts e2e/task-board-acceptance.spec.ts e2e/task-detail-modal.spec.ts --workers=1` → all passed
- **Stop-if:** `NameForm` has a caller that must stay inline besides the column forms.
- **Notes:** `TaskBoard` hosts the add-column window; `BoardColumn` (Step 1) hosts the rename window with `FormWindow`. `NameForm` takes the optional `formId` and `onDirtyChange` of Step 1's `TaskForm` and renders no buttons with a `formId`. `TaskPanel`'s change form has no `formId`, keeps its buttons and reads `saveLabel("task")`; its dialog's accessible name stays the task's title and its h4 stays "Change task" (D9). Board `formMessage` shows in the window only (D12).

### Step 3 — Tag windows (task tags and subscription tags)

- **Tests:** E2E-05, E2E-06, E2E-14, E2E-15
- **Depends on:** Step 1
- **Files:**
  - change `src/app/components/admin/TagManager.tsx`
  - change `src/app/components/admin/TagParts.tsx`
  - change `src/app/components/admin/SubscriptionTagManager.tsx`
  - change `e2e/admin-form-window.spec.ts`
  - change `e2e/tag-tasks.spec.ts`
  - change `e2e/filter-the-board.spec.ts`
  - change `e2e/task-board-acceptance.spec.ts`
  - change `e2e/task-detail-modal.spec.ts`
  - change `e2e/manage-subscription-tags.spec.ts`
  - change `e2e/subscription-tags-and-budget-acceptance.spec.ts`
  - change `e2e/admin-panel-redesign-thermos-f1.spec.ts`
  - change `e2e/admin-type-and-status-styles.spec.ts`
  - Note: the e2e changes above are test data only.
- **Risk:** low — the tag checks, requests and messages are unchanged; only where the form renders.
- **Verify:**
  - `npx playwright test e2e/admin-form-window.spec.ts -g "E2E-05|E2E-06|E2E-14|E2E-15"` → 4 passed
  - `npx playwright test e2e/tag-tasks.spec.ts e2e/manage-subscription-tags.spec.ts e2e/subscription-tags-and-budget-acceptance.spec.ts e2e/filter-the-board.spec.ts --workers=1` → all passed
- **Stop-if:** the opened task's tag editor tests of `e2e/tag-tasks.spec.ts` fail after `TagForm` gains `formId` (`TaskTagsEditor` renders `TagForm` with label "New tag" and its own buttons, and must keep working unchanged).
- **Notes:** `TagForm` (shared by `TagManager` and `TaskTagsEditor`) gains optional `formId`; with it, no own buttons. `TaskTagsEditor` is not touched. The `New tag` buttons become `addLabel("tag")`. Both managers keep lists and delete confirmations inline.

### Step 4 — List entries and posts in a window

- **Tests:** E2E-10, E2E-11, E2E-22
- **Depends on:** Step 1
- **Files:**
  - change `src/app/components/admin/ListEditor.tsx`
  - change `src/app/components/admin/BlogPostsEditor.tsx`
  - change `src/lib/admin/blogposts.ts`
  - change `src/app/components/admin/entryList.module.css`
  - change `e2e/admin-form-window.spec.ts`
  - change `e2e/owner-manages-experience.spec.ts`
  - change `e2e/owner-manages-projects.spec.ts`
  - change `e2e/owner-manages-certifications.spec.ts`
  - change `e2e/owner-manages-tech-stack.spec.ts`
  - change `e2e/owner-manages-blog-posts.spec.ts`
  - change `e2e/owner-previews-blog-post.spec.ts`
  - change `e2e/owner-publishes-projects.spec.ts`
  - change `e2e/cms-entry-lists.spec.ts`
  - change `e2e/cms-editor-save-state.spec.ts`
  - change `e2e/cms-autosave.spec.ts`
  - change `e2e/cms-entry-history.spec.ts`
  - change `e2e/cms-experience-months.spec.ts`
  - change `e2e/cms-global-search.spec.ts`
  - change `e2e/cms-post-date-calendar.spec.ts`
  - change `e2e/cms-post-visual-editor.spec.ts`
  - change `e2e/cms-post-library-images.spec.ts`
  - change `e2e/cms-publish-tracking.spec.ts`
  - change `e2e/cms-admin-redesign-acceptance.spec.ts`
  - change `e2e/require-tag-to-publish-post.spec.ts`
  - change `e2e/blog-tags-and-filter-acceptance.spec.ts`
  - change `e2e/ask-about-blog-posts.spec.ts`
  - change `e2e/hosting-and-backend-migration-acceptance.spec.ts`
  - change `e2e/knowledge-base-acceptance.spec.ts`
  - change `e2e/admin-type-and-status-styles.spec.ts`
  - Note: the e2e changes above are test data only.
- **Risk:** high — `ListEditor` carries autosave, saved versions, history and the leave guard of five sections; the window must not lose typed text or double-save.
- **Verify:**
  - `npx playwright test e2e/admin-form-window.spec.ts -g "E2E-10|E2E-11|E2E-22"` → 3 passed
  - `npx playwright test e2e/cms-entry-lists.spec.ts e2e/cms-autosave.spec.ts e2e/cms-entry-history.spec.ts e2e/cms-editor-save-state.spec.ts e2e/owner-manages-experience.spec.ts e2e/owner-manages-blog-posts.spec.ts e2e/owner-previews-blog-post.spec.ts e2e/require-tag-to-publish-post.spec.ts --workers=1` → all passed
- **Stop-if:** an editor passes `hideFormActions` for a reason other than the Blog preview, or autosave starts while the window's Save is pressed (the `busyRef` guard no longer holds).
- **Notes:** `ListEditor` takes a new prop `thing?: FormThing` (default `"entry"`; Blog posts `"post"`) and a `listBody` that renders always once loaded; when `form !== null` it also renders `FormWindow` with title `Add entry`/`Edit entry` (`Add post`/`Edit post` for Blog), `size="wide"`, `dirty={unsaved}`, `hideActions={hideFormActions}`, `busy`, the existing `<form id>` holding `FieldsHost`. Its old `Save`/`Cancel` buttons, its `reportDirty` calls and the heading focus effect go. The history toggle and panel, `messageLine` (shown in the window while open, on the list otherwise, D12) and autosave stay. Other editors keep their `addLabel`; Blog's becomes `addLabel("post")` ("Add post") in `BLOG_MESSAGES.addLabel`, the default `"Add entry"` is `addLabel("entry")`. `ListEditor` holds all the window work; the Experience, Projects, Certifications and Tech stack editors are not edited (they use the default `thing` and their own `addLabel`), so only Blog posts passes a new prop.
- **Test data to update first (the test author does this before any code):** in every e2e file of this Step's Files, a list or post form is now inside the window (role `dialog`, accessible name `Add entry`/`Edit entry`, `Add post`/`Edit post`).
  - Its Save button reads `saveLabel(thing)` ("Save entry" / "Save post") and its Cancel button `CANCEL_LABEL`, both inside the dialog. A click on a bare "Save" or "Cancel" of the old inline form becomes a click on those, scoped to the dialog.
  - Its heading is the window's title (same words, inside the dialog). A check that the heading is gone after Save or Cancel becomes a check that the dialog is gone.
  - Nothing else a test checks changes: messages, stored values, the leave prompt and its words, autosave timing and Saved/Unsaved indicators keep their assertions.
  - Named explicitly: `e2e/cms-editor-save-state.spec.ts` (E2E-02, 03, 04, 08, 09, 10 at least) and `e2e/cms-autosave.spec.ts` (E2E-06, 07, 15, 16, and E2E-20's file-read check if it reads the ListEditor's old buttons or `reportDirty` call: the dirty report now lives in `FormWindow`, so read it there).
  - Every Verify spec must run to a result in well under a minute per test; a test that waits out its timeout is a missed test-data update, not a code fault.

### Step 5 — Notes in a window

- **Tests:** E2E-12, E2E-13
- **Depends on:** Step 1
- **Files:**
  - change `src/app/components/admin/NotesEditor.tsx`
  - change `src/app/components/admin/NoteForm.tsx`
  - change `src/app/components/admin/notes.module.css`
  - change `e2e/admin-form-window.spec.ts`
  - change `e2e/study-notes-by-course.spec.ts`
  - change `e2e/add-note-sub-topics.spec.ts`
  - change `e2e/move-note-sub-topics.spec.ts`
  - change `e2e/notes-searchable-by-meaning.spec.ts`
  - change `e2e/study-note-history.spec.ts`
  - change `e2e/study-note-subtopics-acceptance.spec.ts`
  - change `e2e/study-note-subtopics-thermos-b1.spec.ts`
  - change `e2e/knowledge-base-acceptance.spec.ts`
  - change `e2e/ask-notes-with-sources.spec.ts`
  - change `e2e/quiz-and-flashcards-from-notes.spec.ts`
  - change `e2e/assistant-names-main-topic.spec.ts`
  - change `e2e/admin-panel-redesign-thermos-f1.spec.ts`
  - Note: the e2e changes above are test data only.
- **Risk:** high — the note save drives search set-up and the leave guard; Cancel with unsaved text must still ask.
- **Verify:**
  - `npx playwright test e2e/admin-form-window.spec.ts -g "E2E-12|E2E-13"` → 2 passed
  - `npx playwright test e2e/study-notes-by-course.spec.ts e2e/add-note-sub-topics.spec.ts e2e/move-note-sub-topics.spec.ts e2e/study-note-history.spec.ts --workers=1` → all passed
- **Stop-if:** the sub topics list or history panel cannot be reached inside the window.
- **Notes:** `NotesEditor` keeps its `view` state but renders `NoteList` always and `FormWindow` (`thing="note"`, wide, `dirty`, `busy`) when `view.mode === "form"`; `NoteForm` loses its Save/Cancel row, its own heading and the guard reporting by `NotesEditor`; `cancelForm` becomes `FormWindow`'s `onClose`. `noticeLine` shows in the window while open, otherwise on the list. Opening a sub topic from the window (`onOpenNote`) keeps its `confirmLeave`.

### Step 6 — Subscription and income windows

- **Tests:** E2E-09, E2E-16, E2E-17, E2E-18
- **Depends on:** Step 1
- **Files:**
  - change `src/app/components/admin/SubscriptionsSection.tsx`
  - change `src/app/components/admin/SubscriptionIncome.tsx`
  - change `src/app/components/admin/subscriptions.module.css`
  - change `e2e/admin-form-window.spec.ts`
  - change `e2e/add-subscriptions.spec.ts`
  - change `e2e/change-and-delete-subscriptions.spec.ts`
  - change `e2e/subscriptions-tracker-acceptance.spec.ts`
  - change `e2e/subscription-monthly-totals.spec.ts`
  - change `e2e/subscription-paid-by-card-acceptance.spec.ts`
  - change `e2e/subscription-paid-by-card-thermos-b2.spec.ts`
  - change `e2e/set-subscription-payment-method.spec.ts`
  - change `e2e/assistant-manages-subscriptions.spec.ts`
  - change `e2e/assistant-manages-all-subscriptions-acceptance.spec.ts`
  - change `e2e/set-monthly-income.spec.ts`
  - change `e2e/subscription-spend-pie.spec.ts`
  - change `e2e/subscription-pie-left-over.spec.ts`
  - change `e2e/subscription-tags-and-budget-acceptance.spec.ts`
  - change `e2e/monthly-card-spending-acceptance.spec.ts`
  - change `e2e/admin-type-and-status-styles.spec.ts`
  - Note: the e2e changes above are test data only.
- **Risk:** low — checks and requests unchanged; the existing `busy` guard stays.
- **Verify:**
  - `npx playwright test e2e/admin-form-window.spec.ts -g "E2E-09|E2E-16|E2E-17|E2E-18"` → 4 passed
  - `npx playwright test e2e/add-subscriptions.spec.ts e2e/change-and-delete-subscriptions.spec.ts e2e/set-monthly-income.spec.ts e2e/set-subscription-payment-method.spec.ts --workers=1` → all passed
- **Stop-if:** a second press of Save income shows an alert although the first save succeeds (the guard is the `running` ref in `useSubscriptionIncome.ts`; `IncomeForm` must ignore a blocked press and show no alert for it).
- **Notes:** `SubscriptionsSection` keeps its fields and `submit`; the `{open && <form>}` block moves into `FormWindow` (`thing="subscription"`, `formId`, `busy={saving}`, `dirty` = any field differs from its opening value); the toolbar's `!open` condition and the page-level notice follow D12. `SubscriptionIncome` shows the amount line and the trigger, and renders `IncomeForm` in `FormWindow` (`thing="income"`); `IncomeForm` loses its Save button and ignores a press the hook blocks (no alert); its saved/failed notice shows in the window on failure and on the box on success.

### Step 7 — Card, amount and repayment windows

- **Tests:** E2E-19, E2E-20, E2E-21
- **Depends on:** Step 1
- **Files:**
  - change `src/app/components/admin/SpendingCards.tsx`
  - change `src/app/components/admin/MonthlySpending.tsx`
  - change `src/app/components/admin/SpendingOffsets.tsx`
  - change `src/app/components/admin/subscriptions.module.css`
  - change `e2e/admin-form-window.spec.ts`
  - change `e2e/manage-spending-cards.spec.ts`
  - change `e2e/record-monthly-spending.spec.ts`
  - change `e2e/record-friend-repayments.spec.ts`
  - change `e2e/monthly-card-spending-acceptance.spec.ts`
  - change `e2e/monthly-card-spending-thermos-d2.spec.ts`
  - change `e2e/spending-friend-offsets-acceptance.spec.ts`
  - change `e2e/monthly-budget-pie.spec.ts`
  - change `e2e/yearly-spending-bars.spec.ts`
  - change `e2e/set-subscription-payment-method.spec.ts`
  - change `e2e/subscription-tags-and-budget-acceptance.spec.ts`
  - Note: the e2e changes above are test data only.
- **Risk:** low — each form keeps its own check and its host's request.
- **Verify:**
  - `npx playwright test e2e/admin-form-window.spec.ts -g "E2E-19|E2E-20|E2E-21"` → 3 passed
  - `npx playwright test e2e/manage-spending-cards.spec.ts e2e/record-monthly-spending.spec.ts e2e/record-friend-repayments.spec.ts e2e/spending-friend-offsets-acceptance.spec.ts --workers=1` → all passed
- **Stop-if:** `SpendingOffsets` repayments cannot be added from the window because it needs a month the page's picker owns (the window's own `MonthPicker` must still open on the page's month).
- **Notes:** `SpendingCards`'s one form (new or rename) and `SpendingOffsets`'s shared `Fields` (add and change) render in `FormWindow`; `MonthlySpending`'s `Row` loses its input and Save button and gains the trigger (D10); the amount window holds one field `Amount for <name>` and the same `onSave`. A repayment's `Fields` already serves both add and change; keep that one component for both windows.
## Version history

| Version | Date | Change |
| --- | --- | --- |
| 4 | 2026-12-21 | Plan correction (Section 8 only): every Files path on its own line; Step 1 Verify has no exclusion. |
| 5 | 2026-12-21 | Plan correction (Section 8 only): Step 2 Files add `BoardColumn.tsx` and `FormWindow.tsx`. |
| 6 | 2026-12-21 | Test row E2E-10 amended: the sign-out form (hidden server-action input) is the one allowed form outside the dialog, as in E2E-02. No other rule, Step or decision changed. |
| 7 | 2026-12-21 | Plan correction (Section 8 only): Step 4 Notes list the test data to update first, including `cms-editor-save-state.spec.ts` and `cms-autosave.spec.ts`. No Files line, Verify, test row or Risk changed. |
