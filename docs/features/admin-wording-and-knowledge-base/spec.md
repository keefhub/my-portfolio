# Same Words And A Calmer Knowledge Base In The Admin Panel — Feature Specification

> Story: [story.md](story.md). Impact: [impact.md](impact.md). Design: docs/requirements/admin-panel-redesign-design.md.
> Version 3 · 2026-12-21

## 1. Scenarios

| Scenario (story.md) | Test rows |
| --- | --- |
| Owner sees "Add" on every create button | E2E-04 |
| Owner sees "Delete" only where the thing is gone for good | E2E-01, E2E-02, E2E-03, E2E-14, E2E-15 |
| Owner sees what each form saves | E2E-05, E2E-06, E2E-07, E2E-08 |
| Owner sees empty states that end in a full stop | E2E-09, E2E-10 |
| Owner sees the chosen Knowledge base area clearly | E2E-11 |
| Owner sees the usage counts as a quiet strip above the switch | E2E-12 |
| Owner reads the Assistant's description | E2E-13 |

## 2. Decisions

- D1 — Updating existing specs to read the new words is approved; each keeps what it checks, none is deleted, skipped or loosened (B13 holds). [human: intent §4]
- D2 — Words follow the proposal's wording table; "Delete" where a thing is gone for good, "Remove" only where the original survives (task link, a paragraph or detail line of an unsaved form, a bottom-bar pick, a course chip). [human: intent §2.4]
- D3 — Look, layout and words only: no route, table, store, load or public file changes; the sign-in card is untouched. [human: intent §3]
- D4 — The text of the delete flow moves with its button: the column's and the checklist item's confirm question, confirm button, confirm group name and the item button's accessible name say "Delete"; and so do the messages of the same action, by the error rule of intent §2.4 and the proposal's wording table: the column's success message becomes "Column deleted." (a sentence, so a full stop), its failure "The column could not be deleted. Try again." and the item's failure "The item could not be deleted. Try again."; the link's "The link could not be removed. Try again." stays (the original survives). [human: orchestrator ruling]
- D5 — Create buttons already read "Add tag" (task tags, subscription tags), "Add card" and "Add note" (landed with `admin-form-window` through `addLabel`). This slice only adds a `[guard]` row (E2E-04) and leaves form names ("New tag form", "New card form", "New sprint") and the task note box label "New note" alone: they are not buttons and many specs find them by name. [auto]
- D6 — The inline create form of the task tag editor (`TaskTagsEditor.tsx`) has its button renamed from "Create tag" to "Save tag"; the form-in-window tag forms already get "Save tag" from the window's foot, and `TagManager.tsx` keeps passing the required `submitLabel` of `TagForm` (`TagParts.tsx` is not touched) but as `saveLabel("tag")` instead of "Save" (the window hides the form's own buttons). [auto]
- D7 — "Save profile" (the profile form) and "Save sprint" (the sprint form) come from `saveLabel`, so `FormThing` gains `profile` and `sprint` as the design says. The Customize bottom bar picker's "Save" is a sheet action, not one of the table's forms: it keeps "Save" (it is read by about ten specs that would otherwise change for no table row). [auto]
- D8 — Full stops are added only to the twelve messages the table names, in their message modules, never in a component: `HISTORY` "No earlier saves yet." and "No saved versions yet.", `images.ts` `emptyList`, `subscriptionTags.ts` `noTags`, `subscriptions.ts` `empty`, `taskLinks.ts` `none`, `taskMove.ts` `empty`, `taskNotes.ts` `empty`, `taskTags.ts` `noTags`, `taskTime.ts` `empty`, plus `taskOverview.ts` `empty` and `taskSprints.ts` `showingAll`. Messages already ending in a full stop (`notes.ts`, `postImages.ts`, `noTagsToChoose`) or not named (`noTagMatch`, `noneUntagged`, `taskFilter.noMatch`, `taskBurndown.noTasks`, the assistant answers) are unchanged. [auto]
- D9 — The segmented control keeps today's group (`role="group"`, name "Knowledge base areas"), three buttons in the order Notes, Ask, Study, `aria-pressed` and the `choose` handler; only its look changes, in `notes.module.css` (a rounded track filled with `--background` and a 1 px `--border`, with the radius of the panel's existing controls in that module, the chosen segment lifted with `--surface`, a shadow and `--foreground` text). The usage region keeps `aria-label="Usage"` and its two rows. [auto]
- D10 — The strip keeps the text and numbers of `UsageLine`; the box (border, fill, radius, padding) goes, a bottom rule (1 px `--border`) stays, font stays ≥ 14 px, and the loading and failed states keep today's words and the `Notice` alert. [auto]
- D11 — The Assistant's one-line description becomes "Describe what to add, change or delete in the panel. Nothing is saved until you approve it."; it states no capability the Assistant lacks (it covers tasks, profile, posts, notes, subscriptions and the lists). [auto]
- D12 — `formWords.ts` stays import-free (B12); a wording is changed in its message module and the component reads it, never a second copy in a component. [auto]
- D13 — Taxonomy sweep: see the story's assumption 10; nothing typed, stored or computed changes. [auto]

## 3. Contract

### Visible text

| Where | Was | Now |
| --- | --- | --- |
| Task column action | Remove | Delete |
| Column confirm group name, question, button | `Confirm remove`, `Remove the column "<name>"?`, `Confirm remove` | `Confirm delete`, `Delete the column "<name>"?`, `Confirm delete` |
| Checklist item button name and text | `Remove item <text>`, Remove | `Delete item <text>`, Delete |
| Checklist confirm group, question, button | `Confirm item remove`, `Remove the item "<text>" permanently? This cannot be undone.`, `Confirm remove item` | `Confirm item delete`, `Delete the item "<text>" permanently? This cannot be undone.`, `Confirm delete item` |
| Column delete success message | Column removed | Column deleted. |
| Column delete failure | The column could not be removed. Try again. | The column could not be deleted. Try again. |
| Checklist item delete failure | The item could not be removed. Try again. | The item could not be deleted. Try again. |
| Task link failure | The link could not be removed. Try again. | unchanged |
| Task link button and confirm | `Remove link <title>`, `Confirm remove link` | unchanged |
| Profile form button | Save | Save profile |
| Sprint form button | Save | Save sprint |
| Task tag editor create button | Create tag | Save tag |
| Empty states | the table of D8 without the full stop | the same, ending in a full stop: "No earlier saves yet.", "No saved versions yet.", "No images uploaded yet.", "No tags yet." (both tag areas), "No subscriptions yet.", "No links yet.", "No tasks here.", "No notes yet." (task notes), "No time entries yet.", "Nothing needs you right now.", "Showing all tasks." |
| Assistant description | "Describe a task to add. Nothing is saved until you approve it." | see D11 |

### Shared pieces

- `src/lib/admin/formWords.ts`: `FormThing` gains `"profile" | "sprint"`; `FORM_THINGS` gains `profile: "profile"`, `sprint: "sprint"`; `saveLabel` and `addLabel` unchanged.
- `src/lib/admin/taskColumns.ts` `columnRemoveQuestion(name)` and `src/lib/admin/taskChecklist.ts` `checklistRemoveQuestion(text)` keep their names and return the new wording; `COLUMN_MESSAGES.removed` / `removeFailed` and `CHECKLIST_MESSAGES.removeFailed` keep their keys and carry the new texts (a component reads them, never a copy).
- Segmented control and strip: classes added to `src/app/components/admin/notes.module.css` (tokens only, no raw colours, no `dark:`), used by `KnowledgeBase.tsx` and `UsageLine.tsx`. `UsageLine.tsx` keeps `Notice` for its failure and `USAGE_LABELS` / `figureText` for its figures.

### Must not

No new file under `src/`, no route, table, migration, dependency or setting; no change to a button's action, the unsaved-changes prompt, or `BottomBarPicker.tsx`; no `.skip`, `.fixme`, `.only` or `test.fail` in any spec; `buttonStyle` objects and inline `style` fills for the chosen segment are not used (the look lives in the module); no `localStorage`.

## 4. Test rows

| ID | Scenario | Method | Start | Action | Expected |
| --- | --- | --- | --- | --- | --- |
| E2E-01 | Delete only where gone for good | e2e | Signed-in owner, Tasks board with the column "Waiting" holding no task | Read the column's actions; press "Delete" | Buttons "Rename", "Delete", "Mark as done column" and none named "Remove"; a group "Confirm delete" shows `Delete the column "Waiting"?` and a "Confirm delete" button; pressing Cancel leaves the column and the group disappears; pressing "Confirm delete" shows "Column deleted." and no "Column removed" |
| E2E-02 | Delete only where gone for good | e2e | A task with the checklist item "Book photo" opened | Read the item's buttons; press "Delete item Book photo" | Buttons "Edit item Book photo" and "Delete item Book photo", no "Remove item …"; group "Confirm item delete" shows `Delete the item "Book photo" permanently? This cannot be undone.` with buttons "Cancel" and "Confirm delete item"; confirming removes the item |
| E2E-03 | Delete only where gone for good | e2e | `[guard]` A task with a link titled "Binary trees" | Read the link's button; press it | The button reads "Remove" (name "Remove link Binary trees") and opens the group "Confirm remove link" with `Remove the link "Binary trees"? Only the link is removed.` |
| E2E-14 | Delete only where gone for good | e2e | Signed-in owner, column "Waiting" with no task, the column delete request made to fail (the test intercepts it with a 500) | Press "Delete", then "Confirm delete" | An alert reads exactly "The column could not be deleted. Try again." and none reads "could not be removed"; the column stays |
| E2E-15 | Delete only where gone for good | e2e | A task with the checklist item "Book photo" opened, the item delete request made to fail (intercepted, 500) | Press "Delete item Book photo", then "Confirm delete item" | An alert in the confirm group reads exactly "The item could not be deleted. Try again." and none reads "could not be removed"; the item stays |
| E2E-04 | "Add" on every create button | e2e | `[guard]` Tasks (Manage tags, a task's tag editor and notes), Subscriptions (Tags, Cards) | Read the create buttons | Buttons "Add tag" (Manage tags and the subscription Tags area), "Add card", "Add note" (a task's notes); no button named "New tag", "New card", "New note" or "Create tag" |
| E2E-05 | What each form saves | e2e | Profile section with the form loaded | Read the form's save button, change the name, press it | The button is named "Save profile" and no button named exactly "Save" is in the section; pressing it saves as before and the saved notice shows |
| E2E-06 | What each form saves | e2e | Tasks board, Sprints form opened | Read the form's save button, fill name and two dates, press it | The button is named "Save sprint", none is named exactly "Save"; the sprint is added as before |
| E2E-07 | What each form saves | e2e | A task opened with its Tags editor and no tag | Type "Urgent" in the tag form and read its button; press it | The button is named "Save tag" (the editor's own "Save tags" stays); the tag is created as before |
| E2E-08 | What each form saves | e2e | `[guard]` Forms opened in turn: Add task, Add note, Add entry (Experience), Add subscription, Add card, Add tag (Manage tags) | Read each window's foot button | "Save task", "Save note", "Save entry", "Save subscription", "Save card", "Save tag"; no foot button is named exactly "Save" |
| E2E-09 | Empty states with a full stop | e2e | Fresh store, one place at a time: a task opened with no notes, no tag, no time entry and no link; Subscriptions with none; an entry's History panel with no saved version; the Tasks board with an empty column; a sprint chosen in the board, then "All tasks" | Navigate to each place | The texts "No notes yet.", "No tags yet.", "No time entries yet.", "No links yet.", "No subscriptions yet.", "No saved versions yet.", "No tasks here.", "Showing all tasks." show exactly (exact match) |
| E2E-10 | Empty states with a full stop | e2e | Overview with nothing due or in progress; the images library with none uploaded; an entry with no earlier saves | Open each | "Nothing needs you right now.", "No images uploaded yet.", "No earlier saves yet." show exactly; the "Open Tasks" button, the "Add subscription" button and the "Notes" heading beside them end with no full stop |
| E2E-11 | Chosen Knowledge base area | e2e | Knowledge base at 1280 px and at 375 px, light and dark | Press "Ask" | Group "Knowledge base areas" holds Notes, Ask, Study in that order; "Ask" has `aria-pressed="true"`, a background different from its neighbours' and a box-shadow other than none, text contrast against its own background ≥ 4.5 in both themes; the three buttons sit in one container (neighbours ≤ 8 px apart, one parent box that contains them); at 375 px the page has no sideways scroll (`scrollWidth ≤ clientWidth`) and each button is ≥ 44 px tall; pressing "Notes" returns the chosen look to Notes |
| E2E-12 | Usage strip | e2e | Knowledge base with usage counts 2 questions today, 5 this month, 1 study today, 3 study this month (the test intercepts `GET /api/admin/study-notes/usage/` and answers those numbers) | Open the section | The "Usage" region sits above the group "Knowledge base areas"; it has no left, right or top border, a computed background-color of `rgba(0, 0, 0, 0)` and a bottom border ≥ 1 px; every figure line has a font size ≥ 14 px; its text is exactly today's text for those numbers; with the read failing it still shows "Usage could not be loaded." as an alert (`USAGE_MESSAGES.loadFailed`) |
| E2E-13 | Assistant description | e2e | Overview open | Read the Assistant's description | It reads "Describe what to add, change or delete in the panel. Nothing is saved until you approve it." and does not contain "Describe a task to add" |

## 8. Steps

### Step 1 — Delete, Save <thing>, the tag button and the Assistant line

- **Tests:** E2E-01, E2E-02, E2E-03, E2E-14, E2E-15, E2E-04, E2E-05, E2E-06, E2E-07, E2E-08, E2E-13
- **Depends on:** none
- **Files:**
  - change `src/lib/admin/formWords.ts`
  - change `src/lib/admin/taskColumns.ts`
  - change `src/lib/admin/taskChecklist.ts`
  - change `src/app/components/admin/BoardColumn.tsx`
  - change `src/app/components/admin/BoardConfirms.tsx`
  - change `src/app/components/admin/TaskChecklist.tsx`
  - change `src/app/components/admin/ProfileEditor.tsx`
  - change `src/app/components/admin/SprintPanel.tsx`
  - change `src/app/components/admin/TaskTagsEditor.tsx`
  - change `src/app/components/admin/TagManager.tsx`
  - change `src/app/components/admin/AssistantChat.tsx`
  - add `e2e/admin-wording-and-knowledge-base.spec.ts`
  - change `e2e/task-board-columns.spec.ts`
  - change `e2e/add-tasks-to-board.spec.ts`
  - change `e2e/delete-a-task.spec.ts`
  - change `e2e/mark-a-done-column.spec.ts`
  - change `e2e/task-board-acceptance.spec.ts`
  - change `e2e/admin-task-board-look.spec.ts`
  - change `e2e/task-checklists.spec.ts`
  - change `e2e/task-sprints.spec.ts`
  - change `e2e/tag-tasks.spec.ts`
  - change `e2e/owner-edits-profile.spec.ts`
  - change `e2e/cms-profile-history.spec.ts`
  - change `e2e/cms-publish-tracking.spec.ts`
  - change `e2e/cms-autosave.spec.ts`
  - change `e2e/cms-editor-save-state.spec.ts`
  - change `e2e/admin-type-and-status-styles.spec.ts`
  - change `e2e/owner-uploads-images.spec.ts`
  - change `e2e/hosting-and-backend-migration-acceptance.spec.ts`
- **Risk:** low — words only; each button keeps its handler.
- **Verify:**
  - `npx playwright test e2e/admin-wording-and-knowledge-base.spec.ts -g "E2E-01|E2E-02|E2E-03|E2E-04|E2E-05|E2E-06|E2E-07|E2E-08|E2E-13|E2E-14|E2E-15"` → 11 passed
  - `npx playwright test e2e/task-board-columns.spec.ts e2e/add-tasks-to-board.spec.ts e2e/delete-a-task.spec.ts e2e/mark-a-done-column.spec.ts e2e/task-board-acceptance.spec.ts e2e/admin-task-board-look.spec.ts e2e/task-checklists.spec.ts e2e/task-sprints.spec.ts e2e/tag-tasks.spec.ts e2e/owner-edits-profile.spec.ts e2e/cms-profile-history.spec.ts e2e/cms-publish-tracking.spec.ts e2e/cms-autosave.spec.ts e2e/cms-editor-save-state.spec.ts e2e/admin-type-and-status-styles.spec.ts e2e/owner-uploads-images.spec.ts e2e/hosting-and-backend-migration-acceptance.spec.ts e2e/task-links.spec.ts e2e/choose-phone-bottom-bar.spec.ts --workers=1` → all pass (built site; run after the test data below is updated)
- **Stop-if:** `saveLabel` is not what `FormWindow` renders for the window foot (then E2E-08 cannot be a guard); `ProfileEditor.tsx` or `SprintPanel.tsx` has more than one submit button.
- **Notes:** Test-data note for the test author: in the older specs above change only locators and expected words to the new UI and keep every assertion's meaning: column "Remove" → "Delete", group "Confirm remove" → "Confirm delete", `Remove the column …` → `Delete the column …`; checklist `Remove item …` → `Delete item …`, `Confirm remove item` → `Confirm delete item`, group `Confirm item remove` → `Confirm item delete`, its question likewise; "Column removed" → "Column deleted." (`task-board-columns` lines 535, 559; `add-tasks-to-board` lines 939, 945; `delete-a-task` line 483; `task-board-acceptance` line 331), "The column could not be removed. Try again." → "The column could not be deleted. Try again." (`task-board-columns` line 644) and "The item could not be removed. Try again." → "The item could not be deleted. Try again." (`task-checklists` line 903), text only; `task-links` line 842 ("The link could not be removed. Try again.") stays; profile "Save" → "Save profile" (only where the click or check is on the profile form: `owner-edits-profile`, `cms-profile-history`, `cms-publish-tracking`, `cms-autosave`, `cms-editor-save-state`, `admin-type-and-status-styles`, `owner-uploads-images`, `hosting-and-backend-migration-acceptance`; other "Save" clicks on the bottom bar picker or a form already in a window stay); sprint "Save" → "Save sprint" (`task-sprints`, `task-board-acceptance`); "Create tag" → "Save tag" (`tag-tasks`); the Assistant text in `hosting-and-backend-migration-acceptance` (line 54 text snapshot) to the new description. `task-links` and `choose-phone-bottom-bar` change nothing; they are listed to prove the link and the bar keep their words. `admin-task-board-look` reads "Remove" on lines 349 and 474. Grep each file for the old word before editing; edit only the lines that read it. Extend `formWords.ts` first.

### Step 2 — Empty states end in a full stop

- **Tests:** E2E-09, E2E-10
- **Depends on:** Step 1
- **Files:**
  - change `src/lib/admin/history.ts`
  - change `src/lib/admin/images.ts`
  - change `src/lib/admin/subscriptionTags.ts`
  - change `src/lib/admin/subscriptions.ts`
  - change `src/lib/admin/taskLinks.ts`
  - change `src/lib/admin/taskMove.ts`
  - change `src/lib/admin/taskNotes.ts`
  - change `src/lib/admin/taskTags.ts`
  - change `src/lib/admin/taskTime.ts`
  - change `src/lib/admin/taskOverview.ts`
  - change `src/lib/admin/taskSprints.ts`
  - change `e2e/admin-wording-and-knowledge-base.spec.ts`
  - change `e2e/add-subscriptions.spec.ts`
  - change `e2e/cms-entry-history.spec.ts`
  - change `e2e/cms-image-gallery.spec.ts`
  - change `e2e/cms-profile-history.spec.ts`
  - change `e2e/filter-the-board.spec.ts`
  - change `e2e/hosting-and-backend-migration-acceptance.spec.ts`
  - change `e2e/manage-subscription-tags.spec.ts`
  - change `e2e/move-tasks-between-columns.spec.ts`
  - change `e2e/overview-my-tasks-card.spec.ts`
  - change `e2e/owner-uploads-images.spec.ts`
  - change `e2e/study-note-history.spec.ts`
  - change `e2e/subscription-monthly-totals.spec.ts`
  - change `e2e/subscription-tags-and-budget-acceptance.spec.ts`
  - change `e2e/subscriptions-tracker-acceptance.spec.ts`
  - change `e2e/tag-tasks.spec.ts`
  - change `e2e/task-board-acceptance.spec.ts`
  - change `e2e/task-dated-notes.spec.ts`
  - change `e2e/task-links.spec.ts`
  - change `e2e/task-sprints.spec.ts`
  - change `e2e/task-time-tracking.spec.ts`
  - change `e2e/owner-google-sign-in.spec.ts`
- **Risk:** low — message constants only.
- **Verify:**
  - `npx playwright test e2e/admin-wording-and-knowledge-base.spec.ts -g "E2E-09|E2E-10"` → 2 passed
  - `npx playwright test e2e/add-subscriptions.spec.ts e2e/cms-entry-history.spec.ts e2e/cms-image-gallery.spec.ts e2e/cms-profile-history.spec.ts e2e/filter-the-board.spec.ts e2e/hosting-and-backend-migration-acceptance.spec.ts e2e/manage-subscription-tags.spec.ts e2e/move-tasks-between-columns.spec.ts e2e/overview-my-tasks-card.spec.ts e2e/owner-uploads-images.spec.ts e2e/study-note-history.spec.ts e2e/subscription-monthly-totals.spec.ts e2e/subscription-tags-and-budget-acceptance.spec.ts e2e/subscriptions-tracker-acceptance.spec.ts e2e/tag-tasks.spec.ts e2e/task-board-acceptance.spec.ts e2e/task-dated-notes.spec.ts e2e/task-links.spec.ts e2e/task-sprints.spec.ts e2e/task-time-tracking.spec.ts e2e/owner-google-sign-in.spec.ts e2e/tag-a-subscription.spec.ts e2e/study-notes-by-course.spec.ts --workers=1` → all pass
- **Stop-if:** a message constant above is also rendered as a button, label or heading (then the full stop would land on it): grep its use before editing.
- **Notes:** Test-data note: an older spec that matches the old text with a non-exact `getByText("No tags yet")` or `toContainText` still passes by substring; edit only exact matches and equality checks (`{ exact: true }`, `toHaveText`, the `EMPTY_LIST` and `NOTHING` constants, the page-text snapshots of `hosting-and-backend-migration-acceptance` and `owner-google-sign-in`) and, for clarity, the others to the new text. `tag-a-subscription` and `study-notes-by-course` change nothing (their texts already end in a full stop) and are run to prove it. Empty-state messages shown by `taskTags.noTags` appear in the task Manage tags window and a task's tag editor.

### Step 3 — Segmented switch and the quiet usage strip

- **Tests:** E2E-11, E2E-12
- **Depends on:** Step 1
- **Files:**
  - change `src/app/components/admin/KnowledgeBase.tsx`
  - change `src/app/components/admin/UsageLine.tsx`
  - change `src/app/components/admin/notes.module.css`
  - change `e2e/admin-wording-and-knowledge-base.spec.ts`
  - change `e2e/question-usage-counts.spec.ts`
  - change `e2e/knowledge-base-acceptance.spec.ts`
- **Risk:** low — look only; the handler and `aria-pressed` stay.
- **Verify:**
  - `npx playwright test e2e/admin-wording-and-knowledge-base.spec.ts -g "E2E-11|E2E-12"` → 2 passed
  - `npx playwright test e2e/question-usage-counts.spec.ts e2e/knowledge-base-acceptance.spec.ts e2e/ask-about-blog-posts.spec.ts e2e/ask-chat-and-courses-acceptance.spec.ts e2e/ask-follow-ups-in-a-chat.spec.ts e2e/ask-from-tasks.spec.ts e2e/ask-notes-with-sources.spec.ts e2e/ask-several-courses.spec.ts e2e/ask-within-one-course.spec.ts e2e/quiz-and-flashcards-from-notes.spec.ts e2e/saved-ask-conversations.spec.ts e2e/summaries-from-notes.spec.ts --workers=1` → all pass
- **Stop-if:** no existing token in `globals.css` reads as a track fill at 4.5 : 1 text contrast in both admin themes; then report it; the track is `--background` with a 1 px `--border` and the chosen segment `--surface`.
- **Notes:** Reuse: `KnowledgeBase.tsx` keeps `choose`, `AREAS` and `aria-pressed`; remove its `pressedStyle` and the `buttonStyle` use once unused. `UsageLine.tsx` drops `regionStyle`'s box, keeps `Notice` and its two rows. Client work: the chosen look comes from `aria-pressed` through the CSS module; never by moving or replacing DOM by hand, never a patched browser global or module-level state. Test-data note: `question-usage-counts` and `knowledge-base-acceptance` read the group and the Usage region: update their locators only if the new markup changes the role or name (it should not; the group name, button names and region name stay); the other Ask and study specs are run, with no edit expected.

### Step 4 — thermos fix (R21): one shared hook for a form window's dirty flag and form id

- **Tests:** none new (structure only; behaviour, words and DOM do not change).
- **Depends on:** Step 1
- **Files:**
  - add `src/app/components/admin/useFormWindow.ts`
  - change `src/app/components/admin/BoardColumn.tsx`
  - change `src/app/components/admin/TagManager.tsx`
  - change `src/app/components/admin/SubscriptionIncome.tsx`
  - change `src/app/components/admin/SpendingCards.tsx`
  - change `src/app/components/admin/SpendingOffsets.tsx`
  - change `src/app/components/admin/MonthlySpending.tsx`
- **Risk:** high — six hosts of the window the panel's forms open in; the leave guard must keep asking exactly when it did.
- **Verify:**
  - `npm run typecheck` and `npm run lint:new`
  - `npx playwright test e2e/admin-wording-and-knowledge-base.spec.ts e2e/task-board-columns.spec.ts e2e/add-tasks-to-board.spec.ts e2e/mark-a-done-column.spec.ts e2e/tag-tasks.spec.ts e2e/subscription-tags-and-budget-acceptance.spec.ts e2e/monthly-card-spending-acceptance.spec.ts e2e/spending-friend-offsets-acceptance.spec.ts e2e/cms-editor-save-state.spec.ts --workers=1` → all pass
- **Stop-if:** a host's dirty rule cannot be passed to the hook without changing when its leave guard asks; report it.
- **Notes:** Reuse: `FormWindow.tsx` (keeps its props `title thing formId dirty busy onClose`) and the `LeaveGuard` it already uses; the hook only supplies `formId` and `dirty` to it and `formId` and `onDirtyChange` to the form. `SubscriptionTagManager` is left to finding R22. State lives in React (the hook's own `useState`/`useEffect`); never module-level state, never a patched browser global, never DOM moved by hand.
- **Done when:**
  - `src/app/components/admin/useFormWindow.ts` exists and exports one hook, `useFormWindow`, that owns a window's dirty flag and its form id and returns the props for `FormWindow` (`formId`, `dirty`) and for the form (`formId`, `onDirtyChange`).
  - The hook resets the dirty flag to false when its window closes or changes (a new open, or another thing edited).
  - The hook lets a host whose dirty state is computed from its own fields (`MonthlySpending`, `SpendingCards`, `SpendingOffsets`) hand that value in, so the host keeps no `useState` dirty flag of its own.
  - `BoardColumn.tsx` has no `useState` named `addDirty` or `renameDirty` and no `setAddDirty` or `setRenameDirty`; it calls `useFormWindow` once for the add-task window and once for the rename window.
  - `TagManager.tsx` has no `const [dirty, setDirty] = useState`; it calls `useFormWindow` once for the new-tag window and once for the edit-tag window, so the two windows share no flag.
  - `SubscriptionIncome.tsx` has no `const [dirty, setDirty] = useState` in its host and takes its `formId` and `dirty` from `useFormWindow`.
  - `SpendingCards.tsx`, `SpendingOffsets.tsx` (both windows) and `MonthlySpending.tsx` take `formId` and `dirty` for `FormWindow` from `useFormWindow`, and no literal `formId=` string is repeated between a `FormWindow` and its form in those files.
  - `FormWindow.tsx` and `SubscriptionTagManager.tsx` are unchanged.
  - No visible text, label, form id value, role or DOM structure changes, and no e2e file is added, changed or deleted.

### Step 5 — thermos fix (R22): one tag Part union for the subscription tag window

- **Tests:** none new (structure only; behaviour, words and DOM do not change).
- **Depends on:** Step 4
- **Files:**
  - change `src/app/components/admin/SubscriptionTagManager.tsx`
  - change `src/app/components/admin/SubscriptionsSection.tsx`
- **Risk:** high — the window's leave guard and its focus return must keep working exactly as before.
- **Verify:**
  - `npm run typecheck` and `npm run lint:new`
  - `npx playwright test e2e/admin-wording-and-knowledge-base.spec.ts e2e/manage-subscription-tags.spec.ts e2e/tag-a-subscription.spec.ts e2e/filter-subscriptions-by-tag.spec.ts e2e/subscription-tags-and-budget-acceptance.spec.ts e2e/assistant-manages-subscription-tags.spec.ts e2e/admin-form-window.spec.ts e2e/admin-subscriptions-layout.spec.ts --workers=1` → all pass
- **Stop-if:** `useFormWindow` (Step 4) is not on the tree, or the leave guard would ask at a different moment once the hook supplies the dirty flag; report it.
- **Notes:** Reuse: `useFormWindow.ts` from Step 4 (dirty flag and form id), `FormWindow.tsx` (props unchanged) and the existing `SubscriptionTagManager`. The one Part value is lifted to `SubscriptionsSection` because its toolbar button opens the new-tag window; the manager receives it and a change callback as props. State lives in React (props and state); never a render-time set-state reset, never DOM moved by hand, never a patched browser global or module-level state. The name text, the message and the focus request live in the window's form, mounted keyed by the Part and initialised from it (`new` empty, `rename` the tag's name), so opening a Part needs no reset code.
- **Done when:**
  - `SubscriptionTagManager.tsx` declares one `Part` union that includes `{ kind: "new" }` beside `rename`, `delete` and `null`, and exports it.
  - `SubscriptionsSection.tsx` holds that Part in one `useState` and has no `creatingTag` or `setCreatingTag`; the toolbar's `onAddTag` sets `{ kind: "new" }`.
  - `SubscriptionTagManager` takes `part` and `onPartChange` props, no longer takes `creating` or `onCreatingChange`, and has no local `useState` for the Part.
  - `SubscriptionTagManager.tsx` has no `inWindow` derived from two sources, no `wasCreating` state and no set-state-during-render block; the window-open check reads `part` alone.
  - `submit()` branches on `part.kind` only (`new` creates, `rename` renames, `delete` returns), with no `creating || !part` or `part && !creating` test.
  - `finish()` closes the window through one `onPartChange(null)` call, with no paired `setPart(null)` plus `onCreatingChange(false)` in any of its branches or in `close()`.
  - The window's dirty flag and form id come from `useFormWindow`; the literal `subscription-tag-form` appears once, as the hook's argument.
  - The focus return to the Tags button after the window closes (`tagButton?.focus()`) still happens in `SubscriptionsSection`.
  - No visible text, label, form id value, role or DOM structure changes, and no e2e file is added, changed or deleted.

### Step 6 — thermos fix (R23): button kinds become classes of `controls.module.css`

- **Tests:** none new (structure only; the computed look, words and DOM do not change).
- **Depends on:** Step 5
- **Files:**
  - change `src/app/components/admin/formParts.tsx`
  - change `src/app/components/admin/controls.module.css`
  - change `src/app/components/admin/AdminPanel.tsx`
  - change `src/app/components/admin/BlogPostsEditor.tsx`
  - change `src/app/components/admin/BoardColumn.tsx`
  - change `src/app/components/admin/BoardConfirms.tsx`
  - change `src/app/components/admin/BurndownPanel.tsx`
  - change `src/app/components/admin/ExperienceEditor.tsx`
  - change `src/app/components/admin/FormWindow.tsx`
  - change `src/app/components/admin/HistoryPanel.tsx`
  - change `src/app/components/admin/ImageLibrary.tsx`
  - change `src/app/components/admin/LeaveGuard.tsx`
  - change `src/app/components/admin/ListEditor.tsx`
  - change `src/app/components/admin/MonthlySpending.tsx`
  - change `src/app/components/admin/NameForm.tsx`
  - change `src/app/components/admin/NoteForm.tsx`
  - change `src/app/components/admin/NoteList.tsx`
  - change `src/app/components/admin/NoteSubTopics.tsx`
  - change `src/app/components/admin/NotesEditor.tsx`
  - change `src/app/components/admin/PostBodyField.tsx`
  - change `src/app/components/admin/PostBodyVisual.tsx`
  - change `src/app/components/admin/PostPreview.tsx`
  - change `src/app/components/admin/ProfileEditor.tsx`
  - change `src/app/components/admin/ProjectsEditor.tsx`
  - change `src/app/components/admin/PublishButton.tsx`
  - change `src/app/components/admin/SpendingCards.tsx`
  - change `src/app/components/admin/SpendingOffsets.tsx`
  - change `src/app/components/admin/SprintPanel.tsx`
  - change `src/app/components/admin/StudyPanel.tsx`
  - change `src/app/components/admin/SubscriptionEntry.tsx`
  - change `src/app/components/admin/SubscriptionTagChoice.tsx`
  - change `src/app/components/admin/SubscriptionTagManager.tsx`
  - change `src/app/components/admin/SubscriptionsSection.tsx`
  - change `src/app/components/admin/SubscriptionsToolbar.tsx`
  - change `src/app/components/admin/SummaryView.tsx`
  - change `src/app/components/admin/TagManager.tsx`
  - change `src/app/components/admin/TagParts.tsx`
  - change `src/app/components/admin/TaskBoard.tsx`
  - change `src/app/components/admin/TaskChecklist.tsx`
  - change `src/app/components/admin/TaskDetails.tsx`
  - change `src/app/components/admin/TaskFilters.tsx`
  - change `src/app/components/admin/TaskForm.tsx`
  - change `src/app/components/admin/TaskLinks.tsx`
  - change `src/app/components/admin/TaskNotes.tsx`
  - change `src/app/components/admin/TaskTagsEditor.tsx`
  - change `src/app/components/admin/TaskTime.tsx`
  - change `src/app/components/admin/TechStackEditor.tsx`
  - change `src/app/components/admin/YearMonthChoice.tsx`
  - change `src/app/components/admin/entryList.module.css`
- **Risk:** high — about fifty call sites of the one button family, in light and dark.
- **Verify:**
  - `npm run typecheck` and `npm run lint:new`
  - `npx playwright test e2e/admin-panel-redesign-design.spec.ts e2e/admin-type-and-status-styles.spec.ts e2e/admin-shell-and-overview.spec.ts e2e/admin-panel-redesign-thermos-f1.spec.ts e2e/owner-publishes-profile.spec.ts e2e/admin-wording-and-knowledge-base.spec.ts e2e/admin-form-window.spec.ts --workers=1` → all pass
  - `npx playwright test e2e/task-*.spec.ts e2e/add-tasks-to-board.spec.ts e2e/tag-tasks.spec.ts e2e/mark-a-done-column.spec.ts --workers=1` → all pass (task board)
  - `npx playwright test e2e/*subscription*.spec.ts e2e/monthly-card-spending-acceptance.spec.ts e2e/spending-friend-offsets-acceptance.spec.ts --workers=1` → all pass (subscriptions)
  - `npx playwright test e2e/knowledge-base-acceptance.spec.ts e2e/study-*.spec.ts --workers=1` → all pass (knowledge base)
  - `npx playwright test e2e/owner-manages-*.spec.ts e2e/owner-edits-profile.spec.ts e2e/cms-entry-history.spec.ts e2e/cms-post-visual-editor.spec.ts --workers=1` → all pass (list editors)
- **Stop-if:** a locked spec reads a button's computed colour, size, padding or radius and would differ after the move; report it, never edit the spec. A call site's one-off style cannot sit beside a `className`; report it.
- **Notes:** Reuse: `controls.module.css` already holds the `error` and `status` classes of `ErrorMessage` and `StatusLabel`; the button classes go in the same module, which `formParts.tsx` already imports. Style with the tokens of `globals.css` only, giving the old objects' values (`--foreground`, `--background`, `--surface-alt`, `--border`, `--border-strong`, `--radius-sm`, `--radius-md`); no raw colour, no Tailwind `dark:`. Hover, focus-visible and disabled states use existing tokens. State lives in CSS: never a style object toggled in React for hover or focus, never DOM moved by hand, never a patched browser global. A call site with its own `className` merges it with the kind's class by a plain template string, as `ErrorMessage` does; a call site's one-off style (`alignSelf`, `font`, `padding`, `opacity`, `borderColor`) stays on that site as a `style` object that no longer spreads `buttonStyle`. `PublishButton.tsx` must keep a `var(--` string or a `./formParts` import (E2E-17 of `owner-publishes-profile.spec.ts`).
- **Done when:**
  - `controls.module.css` has one class for each of `primary`, `secondary`, `quiet` and `addRow`, with the same computed colours, min sizes, border, padding and radius as the four old objects in light and dark.
  - Each of the four classes has a `:hover`, a `:focus-visible` and a `:disabled` rule that use existing `globals.css` tokens only.
  - `formParts.tsx` has no `BUTTON_KINDS`, no `buttonStyle` and no `React.CSSProperties` object for a button.
  - `buttonProps(kind)` returns `{ className, "data-variant": kind }` and no `style` key.
  - No file under `src/` contains `buttonStyle` or `BUTTON_KINDS`, and none reads `buttonProps(...).style` (rule B16 of `admin-panel-redesign-design.spec.ts` passes).
  - Every former `style={buttonStyle}` and every `...buttonStyle` spread uses `buttonProps("secondary")` (or the kind the site already used), with its existing `className` merged and its extra one-off style left on that site.
  - `NoteList.tsx`, `TaskLinks.tsx`, `ProfileEditor.tsx`, `StudyPanel.tsx` and `SummaryView.tsx` have no module-level style constant that spreads `buttonStyle`.
  - `ListEditor.tsx` and `KnowledgeBase.tsx` mark a pressed button through `aria-pressed` and the CSS module, not a spread style object.
  - `data-variant` stays on every button that had it.
  - No visible text, label, role or DOM structure changes, and no e2e file is added, changed or deleted.

### Step 7 — thermos fix (T31): NameForm is the one name form

- **Tests:** none new (structure only; behaviour, words and DOM do not change).
- **Depends on:** Step 6
- **Files:**
  - change `src/app/components/admin/NameForm.tsx`
  - change `src/app/components/admin/SubscriptionTagManager.tsx`
- **Risk:** high — two windows' leave guard, focus on open and error display must behave as before.
- **Verify:**
  - `npm run typecheck` and `npm run lint:new`
  - `npx playwright test e2e/admin-wording-and-knowledge-base.spec.ts e2e/manage-subscription-tags.spec.ts e2e/tag-a-subscription.spec.ts e2e/filter-subscriptions-by-tag.spec.ts e2e/subscription-tags-and-budget-acceptance.spec.ts e2e/assistant-manages-subscription-tags.spec.ts e2e/admin-form-window.spec.ts e2e/admin-subscriptions-layout.spec.ts --workers=1` → all pass
  - `npx playwright test e2e/task-board-columns.spec.ts e2e/add-tasks-to-board.spec.ts e2e/mark-a-done-column.spec.ts e2e/tag-tasks.spec.ts --workers=1` → all pass
- **Stop-if:** the subscription tag window cannot be built on `NameForm` without changing a visible word, label, error element, form `aria-label`, input id or when the leave guard asks; report it.
- **Notes:** Reuse: `NameForm.tsx` (the Tasks board's column rename, also used by `TaskBoard.tsx`) becomes the one name form; `useFormWindow` (Step 4) and `FormWindow` stay as they are. The new props are optional and default to the column rename's current words, so `BoardColumn.tsx` and `TaskBoard.tsx` need no edit. The window's own check (`checkTagName`) and save stay in `SubscriptionTagManager`; `NameForm` only gets an error slot for what the host returns. State lives in React (props and state); never DOM moved by hand, never a patched browser global or module-level state. `TagForm` (`TagParts.tsx`) is left unchanged: its name sits inside a `<label>` beside a colour fieldset, reports dirty from name and colour together and focuses by an `autoFocus` prop, so sharing the name field would need a mode for each.
- **Done when:**
  - `NameForm.tsx` takes optional props for its label text (default "Column name"), its form `aria-label`, its input id and an error slot that, when given, replaces the `FieldError` line; with none given its markup and words are the same as today.
  - `NameForm` reports dirty in one way only, `typed !== initial` through `onDirtyChange`, and focuses its input on mount.
  - `SubscriptionTagManager.tsx` has no `TagNameForm` function and no `useRef` or focus effect of its own for the name box; its window renders `NameForm` keyed as before (`new` or the tag's id).
  - The label stays "Tag name", the form `aria-label` stays "New tag form" or "Rename tag form", the input id stays `subscription-tag-name`, and the failure shows as the same `Notice` (`status` or `alert`) inside the window.
  - The host still runs `checkTagName` and `subscriptionTagProblemMessage` before saving and sends the trimmed name to `onCreate` or `onRename`; the problem is shown in the slot.
  - `NameForm` imports no subscription module, and `SubscriptionTagManager.tsx` imports `NameForm` from `./NameForm`.
  - `TagParts.tsx` is unchanged.
  - No visible text, label, form id value, role or DOM structure changes, and no e2e file is added, changed or deleted.

### Step 8 — thermos fix (T32): FormWindow owns its form id and dirty flag

- **Tests:** none new (structure only; behaviour, words and DOM do not change).
- **Depends on:** Step 7
- **Files:**
  - change `src/app/components/admin/FormWindow.tsx`
  - delete `src/app/components/admin/useFormWindow.ts`
  - change `src/app/components/admin/BoardColumn.tsx`
  - change `src/app/components/admin/TagManager.tsx`
  - change `src/app/components/admin/SpendingOffsets.tsx`
  - change `src/app/components/admin/SpendingCards.tsx`
  - change `src/app/components/admin/MonthlySpending.tsx`
  - change `src/app/components/admin/SubscriptionIncome.tsx`
  - change `src/app/components/admin/SubscriptionTagManager.tsx`
  - change `src/app/components/admin/SubscriptionsSection.tsx`
  - change `src/app/components/admin/NotesEditor.tsx`
  - change `src/app/components/admin/TaskBoard.tsx`
  - change `src/app/components/admin/ListEditor.tsx`
- **Risk:** high — about fifteen hosts of the window the panel's forms open in; the leave guard must keep asking exactly when it did.
- **Verify:**
  - `npm run typecheck` and `npm run lint:new`
  - `npx playwright test e2e/admin-wording-and-knowledge-base.spec.ts e2e/admin-panel-redesign-design.spec.ts e2e/admin-form-window.spec.ts e2e/cms-editor-save-state.spec.ts e2e/task-board-columns.spec.ts e2e/add-tasks-to-board.spec.ts e2e/mark-a-done-column.spec.ts e2e/tag-tasks.spec.ts --workers=1` → all pass
  - `npx playwright test e2e/subscription-tags-and-budget-acceptance.spec.ts e2e/monthly-card-spending-acceptance.spec.ts e2e/spending-friend-offsets-acceptance.spec.ts e2e/manage-subscription-tags.spec.ts e2e/tag-a-subscription.spec.ts e2e/admin-subscriptions-layout.spec.ts --workers=1` → all pass
  - `npx playwright test e2e/study-notes-by-course.spec.ts e2e/add-note-sub-topics.spec.ts e2e/cms-entry-lists.spec.ts e2e/owner-manages-experience.spec.ts --workers=1` → all pass
- **Stop-if:** a host's leave guard would ask at a different moment, or a dialog name, focus return or Escape behaviour would change, once `FormWindow` owns the flag; report it. A locked e2e file would need a change; report BLOCKED.
- **Notes:** Reuse: `FormWindow.tsx` is extended in place and keeps importing `./Modal` and `./LeaveGuard` and not `./TaskModal` (design row B2); no new file. The host renders `{open && <FormWindow ...>}`, so the dirty flag (React state inside `FormWindow`) resets because the window unmounts when it closes; where one host switches between things without closing, the host gives `FormWindow` a `key` for the thing. `children` becomes a function receiving `{ formId, onDirtyChange }`; `formId` is a prop of `FormWindow` given once. A host whose dirty value is computed from its own fields (`MonthlySpending`, `SpendingCards`, `SpendingOffsets`) passes an optional `dirty` prop that takes precedence over the reported flag. State lives in React (props, state); never module-level state, never a patched browser global, never DOM moved by hand.
- **Done when:**
  - `src/app/components/admin/useFormWindow.ts` no longer exists and no file in `src/` imports or names `useFormWindow`.
  - `FormWindow.tsx` holds the dirty flag in its own `useState`, passes it to its leave guard and takes `formId` as a prop used for the foot's Save button.
  - `FormWindow.tsx` hands `{ formId, onDirtyChange }` to its child through a render-prop `children` function, and takes an optional `dirty` prop that overrides the reported flag for a host that works it out from its own fields.
  - `FormWindow.tsx` imports `./Modal` and `./LeaveGuard` and does not import `./TaskModal`.
  - `BoardColumn.tsx` (add-task and rename windows), `TagManager.tsx` (new and edit windows), `SpendingOffsets.tsx` (both windows), `SpendingCards.tsx`, `MonthlySpending.tsx`, `SubscriptionIncome.tsx`, `SubscriptionTagManager.tsx`, `SubscriptionsSection.tsx`, `NotesEditor.tsx`, `TaskBoard.tsx` and `ListEditor.tsx` render `FormWindow` only while their window is open and call no hook for the window's flag or id.
  - In those files no `open` expression is passed to a hook, no literal form id string appears both on a `FormWindow` and on the form it holds (it is given once and reaches the form through the render prop), and each form receives `formId` and `onDirtyChange` from the render prop.
  - `SubscriptionIncome.tsx` has no `wasOpen` state or reset and no constant named `window` that shadows the global.
  - The leave prompt (Stay / Leave without saving), the dialog names, Close, focus return, Escape and every visible word are unchanged.
  - No visible text, label, form id value, role or DOM structure changes, and no e2e file is added, changed or deleted.

### Step 9 — thermos fix (C1): Modal keeps focus and returns it to the opener

- **Tests:** none of the spec's rows; the new file `e2e/admin-panel-redesign-thermos-c1.spec.ts` holds these, each failing on today's code. Signed-in owner, desktop width, Tasks board; a window is opened by focusing its button and pressing Enter; "a press on the scrim" is a mouse click at (5, 5).
  - `E2E-C1-01:` a column's "Rename", then Escape: the window is gone and that "Rename" button is focused.
  - `E2E-C1-02:` "Add column", then "Cancel": the "Add column" button is focused.
  - `E2E-C1-03:` a column's "Add task", then Escape: that column's "Add task" button is focused.
  - `E2E-C1-04:` in "Manage tags", "Edit tag <name>", then Escape: that "Edit tag <name>" button is focused.
  - `E2E-C1-05:` "Add column" with nothing typed, a press on the scrim (the window stays and focus is still inside the dialog), then Escape: the window closes.
  - `E2E-C1-06:` "Add column" with a typed name, a press on the scrim, then Tab: focus is inside the dialog; then Escape: "Leave without saving?" shows, and after "Stay" the typed name is still there.
- **Depends on:** Step 8
- **Files:**
  - change `src/app/components/admin/Modal.tsx`
  - add `e2e/admin-panel-redesign-thermos-c1.spec.ts`
- **Reuse:** `Modal.tsx` is the one dialog shell under `FormWindow` and `TaskModal` (design B15), so both faults are fixed there once; no new production file, and no change to `TaskModal.tsx`, `FormWindow.tsx`, `NameForm.tsx` or any host. The hosts' own `.focus()` calls (`TagManager.closeNew`, `SubscriptionsSection`, `SpendingCards`) stay: they run before the Modal's cleanup, which has the last word while the opener is still on the page, and they remain the fallback when it is gone.
- **Risk:** high — the one shell under every form window and the opened task.
- **Verify:**
  - `npm run typecheck` and `npm run lint:new`
  - `npx playwright test e2e/admin-panel-redesign-thermos-c1.spec.ts` → 6 passed
  - `npx playwright test e2e/task-detail-modal.spec.ts e2e/admin-form-window.spec.ts e2e/admin-panel-redesign-design.spec.ts e2e/admin-panel-redesign-acceptance.spec.ts e2e/task-board-columns.spec.ts e2e/add-tasks-to-board.spec.ts e2e/tag-tasks.spec.ts e2e/delete-a-task.spec.ts e2e/mark-a-done-column.spec.ts --workers=1` → all pass
  - `npx playwright test e2e/manage-subscription-tags.spec.ts e2e/admin-subscriptions-layout.spec.ts e2e/monthly-card-spending-acceptance.spec.ts e2e/spending-friend-offsets-acceptance.spec.ts e2e/study-notes-by-course.spec.ts e2e/cms-global-search.spec.ts e2e/cms-editor-save-state.spec.ts --workers=1` → all pass
- **Stop-if:** an existing spec expects focus somewhere other than the opener after a window closes, or would need a change; a window is found that is replaced by another in the same render (the new one would record an element of the old one). Report it.
- **Notes:** The element to restore is read during the Modal's first render (a lazy `useState`, or a ref set then), before any child effect can move focus; the restore stays in the existing effect's cleanup. Do not use `useLayoutEffect` for it instead: its cleanup would run while an opener that is re-enabled in the same commit is still disabled. Scrim focus is kept by cancelling the default of a mouse down whose target is the scrim itself. State stays in React; never a `document` or `window` key listener, never event capture on `document`, never module-level state, never DOM moved by hand.
- **Done when:**
  - `Modal.tsx` records the element to restore during its first render, not inside a `useEffect` or `useLayoutEffect`.
  - The effect's cleanup still restores focus to that element, only when it is still connected and is not `<body>`, and still restores the body's scroll.
  - The scrim has an `onMouseDown` that calls `preventDefault` only when the event's target is the scrim itself, so focus stays in the dialog and a press inside the dialog behaves as before.
  - Escape and the Tab trap stay in the dialog element's `onKeyDown`; `Modal.tsx` adds no listener on `document` or `window`.
  - The opened task behaves as before: `TaskModal.tsx` is not edited, and `onScrimPress` still fires for a press that starts and ends on the scrim.
  - No host file is edited.
  - `e2e/admin-panel-redesign-thermos-c1.spec.ts` exists with the six tests above, and no other e2e file is added, changed or deleted.
  - No visible text, label, form id value, role or DOM structure changes.

### Step 10 — thermos fix (C2): a post window opens on the form, not on the last preview

- **Tests:** none of the spec's rows; the new file `e2e/admin-panel-redesign-thermos-c2.spec.ts` holds these, each failing on today's code. Signed-in owner, desktop width, Blog posts; "the form" means the open window shows the "Title" field and the "Save post" button and has no "Back to form" button. Posts A and B are two drafts with different titles and plain Markdown bodies.
  - `E2E-C2-01:` "Add post", "Preview", the window's "Close", "Add post": the form, with an empty "Title".
  - `E2E-C2-02:` "Edit" on A, "Preview", Escape, "Edit" on B: the form, with B's title in "Title".
  - `E2E-C2-03:` "Add post", type a title, "Preview", "Close", "Leave without saving", "Add post": the form, with an empty "Title".
  - `E2E-C2-04:` "Edit" on A, "Markdown", "Preview", "Close", "Edit" on B: the form, with the "Visual" button pressed (`aria-pressed="true"`) and "Markdown" not pressed.
- **Depends on:** Step 9
- **Files:**
  - change `src/app/components/admin/BlogPostsEditor.tsx`
  - add `e2e/admin-panel-redesign-thermos-c2.spec.ts`
- **Reuse:** `FormWindow` unmounts its children when the window closes, and `renderFields` in `BlogPostsEditor.tsx` is what it renders, so a small wrapper component in `BlogPostsEditor.tsx`, returned by `renderFields` around both the preview and the form, lives exactly as long as one open window. Its unmount cleanup resets the editor's `previewing` and `bodyMemory`. `ListEditor.tsx`, `PostBodyField.tsx`, `PostPreview.tsx` and `FormWindow.tsx` are used as they are; no new production file.
- **Risk:** high — the preview and body view memory must still survive Preview and Back to form inside one window.
- **Verify:**
  - `npm run typecheck` and `npm run lint:new`
  - `npx playwright test e2e/cms-entry-lists.spec.ts e2e/cms-editor-save-state.spec.ts e2e/cms-autosave.spec.ts e2e/admin-form-window.spec.ts e2e/cms-global-search.spec.ts --workers=1` → all pass
  - `npx playwright test e2e/admin-panel-redesign-thermos-c2.spec.ts` → 4 passed
  - `npx playwright test e2e/owner-previews-blog-post.spec.ts e2e/cms-post-visual-editor.spec.ts e2e/cms-post-library-images.spec.ts e2e/owner-manages-blog-posts.spec.ts e2e/require-tag-to-publish-post.spec.ts --workers=1` → all pass
- **Stop-if:** an existing spec expects a reopened post window to show the preview or to keep the chosen body view, or would need a change; the wrapper would remount between Preview and Back to form. Report it.
- **Notes:** Orchestrator ruling: `ListEditorProps` gets no new prop, because `cms-autosave` E2E-20 and `cms-editor-save-state` E2E-26 pin its exact list and a fix never edits an existing test. The reset is one effect cleanup in the wrapper (the wrapper is the same component type at the same place in both branches, so toggling Preview does not unmount it); never a reset inside `PostBodyField` or `PostPreview`, never a remount key on `ListEditor`, never module-level state, never DOM moved by hand. Keep the Verify order: the lists group runs right after the gate's build, because the blog post group publishes `/blog/hello-world/`, which `next start` keeps on disk, and `cms-autosave` E2E-03 expects a 404 there.
- **Done when:**
  - `ListEditor.tsx` is not edited and `ListEditorProps` is unchanged.
  - `BlogPostsEditor.tsx` has one wrapper component around everything `renderFields` returns, and its unmount cleanup sets `previewing` to `false`.
  - In the same cleanup `bodyMemory.current` becomes `{ view: null, failedBody: null, previewing: false }`.
  - Inside one open window nothing changes: "Preview" and "Back to form" set `previewing` and `bodyMemory.current.previewing` as before, the chosen body view and `failedBody` survive the trip, and `hideFormActions={previewing}` stays.
  - `PostBodyField.tsx` and `PostPreview.tsx` are not edited.
  - `e2e/admin-panel-redesign-thermos-c2.spec.ts` exists with the four tests above, and no other e2e file is added, changed or deleted.
  - No visible text, label, form id value, role or DOM structure changes.

## Version history

| Version | Date | Change |
| --- | --- | --- |
| 3 | 2026-12-21 | Steps 1–3 as written |
| 3 | 2026-12-21 | Appended Step 4, thermos fix R21 (shared `useFormWindow` hook); nothing earlier changed |
| 3 | 2026-12-21 | Appended Step 5, thermos fix R22 (one tag Part union); nothing earlier changed |
| 3 | 2026-12-21 | Appended Step 6, thermos fix R23 (button kinds as `controls.module.css` classes); nothing earlier changed |
| 3 | 2026-12-21 | Step 6's Files list each file on its own line (the gate reads one path per line); orchestrator ruling |
| 3 | 2026-12-21 | Appended Step 7, thermos fix T31 (`NameForm` is the one name form); nothing earlier changed |
| 3 | 2026-12-21 | Appended Step 8, thermos fix T32 (`FormWindow` owns its form id and dirty flag; `useFormWindow` deleted); nothing earlier changed |
| 3 | 2026-12-22 | Appended Step 9, thermos fix C1 (`Modal` returns focus to the opener and keeps it after a scrim press); nothing earlier changed |
| 3 | 2026-12-22 | Appended Step 10, thermos fix C2 (a post window opens on the form, not on the last post's preview or body view); nothing earlier changed |
| 3 | 2026-12-22 | Step 10 (thermos fix C2) resets the preview from a wrapper inside the window, with no new `ListEditor` prop; orchestrator ruling |
| 3 | 2026-12-22 | Step 10's Verify runs the lists group first, on the fresh build; orchestrator ruling |
