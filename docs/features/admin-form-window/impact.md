# Create And Edit Forms In A Window — Impact

> Spec: [spec.md](spec.md). Date: 2026-12-21.

## Files

All paths opened in this session or found with `git grep`/`Grep`; callers from `Grep` of the import path under `src/` and `e2e/`.

| Path | Class | Verified | Callers affected | Why |
| ---- | ----- | -------- | ---------------- | --- |
| `src/app/components/admin/FormWindow.tsx` | add | `Glob` of the folder: absent | `BoardColumn`, `TaskBoard`, `TagManager`, `SubscriptionTagManager`, `ListEditor`, `NotesEditor`, `SubscriptionsSection`, `SubscriptionIncome`, `SpendingCards`, `MonthlySpending`, `SpendingOffsets` (new) | The one window |
| `src/lib/admin/formWords.ts` | add | `Grep formWords\|saveLabel` over `src`: no match | `FormWindow` and the hosts above | `FORM_THINGS`, `saveLabel`, `addLabel` |
| `src/app/components/admin/TaskModal.tsx` | change | opened; only `BoardColumn.tsx` imports it (`Grep <TaskModal`) | `BoardColumn` | `onEscape` prop |
| `src/app/components/admin/taskBoard.module.css` | change | opened lines 478-530, 804-840; `.modal` under `max-width: 40rem` is full screen today | opened task dialog, every window, `TaskForm`, `NameForm`, `TagParts` | sheet under 640 px, window head/body/foot |
| `src/app/components/admin/BoardColumn.tsx`, `TaskBoard.tsx`, `TaskForm.tsx`, `NameForm.tsx`, `TaskPanel.tsx` | change | opened | `useTaskBoard` (types), `TaskPanel` is the only other `TaskForm` caller | Add task, add/rename column in windows; Save words |
| `src/app/components/admin/TagManager.tsx`, `TagParts.tsx`, `SubscriptionTagManager.tsx` | change | opened; `TagForm` is used by `TagManager` and `TaskTagsEditor` | `TaskTagsEditor` keeps the inline form | tag windows |
| `src/app/components/admin/ListEditor.tsx` and the five editors, `src/lib/admin/blogposts.ts`, `entryList.module.css` | change | opened `ListEditor`; `Grep <ListEditor` shows five editors only | Experience, Projects, Certifications, Tech stack, Blog posts | list form in a wide window |
| `NotesEditor.tsx`, `NoteForm.tsx`, `notes.module.css` | change | opened; `NoteForm` is rendered by `NotesEditor` only | `KnowledgeBase.tsx` (uses `useLeaveGuard` only) | note window |
| `SubscriptionsSection.tsx`, `SubscriptionIncome.tsx`, `subscriptions.module.css` | change | opened | `AdminPanel` | subscription and income windows |
| `SpendingCards.tsx`, `MonthlySpending.tsx`, `SpendingOffsets.tsx` | change | opened | `SpendingArea.tsx` | card, amount, repayment windows |
| `e2e/admin-form-window.spec.ts` | add | `ls e2e`: absent | none | the feature's spec |
| older `e2e/*.spec.ts` listed per Step | change | `Grep` of trigger words (Add task, New tag, New card, Save amount for, Add entry, Add note, Save income, Add subscription, Rename, Edit) | each lists its own tests | test data only (D1) |
| `src/app/components/admin/LeaveGuard.tsx`, `useLockedAction.ts`, `formParts.tsx`, `StatusLabel.tsx` | read-only | opened | many | reused as they are |
| `src/app/components/admin/TaskTagsEditor.tsx`, `TaskDetails.tsx`, `TaskNotes.tsx`, `TaskChecklist.tsx`, `TaskTime.tsx`, `TaskLinks.tsx`, `ProfileEditor.tsx`, `SprintPanel.tsx` | don't-touch | D5, D6 | none | stay inline (SprintPanel's add-sprint form belongs to the wording slice) |
| `src/app/globals.css`, `src/app/api/**`, `src/lib/server/**`, `supabase/**`, `package.json`, public pages | don't-touch | intent §5 | none | no route, store or dependency |

## Safety facts

| Change | Safety fact | Level reached (1–5) | Proof |
| ------ | ----------- | ------------------- | ----- |
| `TaskModal` `onEscape` | Without the prop the dialog behaves as today; the only existing caller passes no prop | 3 | `TaskModal.tsx:44-52` branch order kept; `Grep <TaskModal` finds `BoardColumn.tsx:129` only |
| `LeaveGuard` single reporter | `reportDirty` is one boolean (`LeaveGuard.tsx:37-39`), so two reporters would overwrite each other: `ListEditor` (`ListEditor.tsx:598-604`) and `NotesEditor` (`NotesEditor.tsx:80-86`) must stop reporting once `FormWindow` does | 3 | Walked: both call `reportDirty(false)` on unmount, which would clear the window's flag; D14 removes them. Step 3 and Step 4 are `high` |
| Window rendered inside a lane | A fixed overlay is trapped by an ancestor `transform`, `filter` or `contain`; `.column` and `.columns` have none | 2 | `taskBoard.module.css:58-78`; `Grep transform` finds only `BoardDnd.tsx:294` on a card and `panel.module.css` |
| Phone sheet | The opened task is full screen under 40rem today; the sheet changes it too, and `task-detail-modal.spec.ts` may pin the old geometry | unproven | Step 1's Stop-if and Verify run that spec |
| One alert per failed save | `ListEditor` and `NotesEditor` render their notice only inside the form body today; with the list beside the window a page-level copy would duplicate it | 3 | `ListEditor.tsx:587-590,626,754`; D12, E2E-20 |
| Double press | `saveTask` uses `lock.isLocked()` (`useTaskBoard.ts:221`), `ListEditor` `busyRef`, subscriptions `busy.current`; the income form has no local lock | 3 | `SubscriptionIncome.tsx:31-45`; Step 5 Stop-if |

**Risks**: (1) ListEditor autosave while the window's Save is pressed (`ListEditor.tsx:296-351`), carried by Step 3's `busyRef` Stop-if and E2E-11. (2) Existing specs that fill forms inline break in bulk (about 45 references over 70 spec files by trigger text): carried by the per-Step Verify lists. (3) `getByRole("button", { name: "Save" })` exact matches change; D1.

**Before merge**: E2E-01 to E2E-23 all pass; the listed older specs per Step pass with every assertion intact.
