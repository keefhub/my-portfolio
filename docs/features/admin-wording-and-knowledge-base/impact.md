# Same Words And A Calmer Knowledge Base In The Admin Panel — Impact

> Spec: [spec.md](spec.md). Date: 2026-12-21.

## Files

| Path | Class | Verified | Callers affected | Why |
| ---- | ----- | -------- | ---------------- | --- |
| `src/lib/admin/formWords.ts` | change | opened; no imports (B12) | `FormWindow.tsx`, editors via `saveLabel` | adds `profile`, `sprint` |
| `src/lib/admin/taskColumns.ts`, `taskChecklist.ts` | change | opened; `columnRemoveQuestion`, `checklistRemoveQuestion` | `BoardConfirms.tsx`, `TaskChecklist.tsx`, older column and checklist specs | Delete wording |
| `src/app/components/admin/BoardColumn.tsx`, `BoardConfirms.tsx`, `TaskChecklist.tsx` | change | opened | the six column specs, `task-checklists` | Delete button, confirm group and button |
| `ProfileEditor.tsx`, `SprintPanel.tsx`, `TaskTagsEditor.tsx`, `TagManager.tsx` | change | opened | profile, sprint and tag specs | "Save <thing>" |
| `AssistantChat.tsx` | change | line 150 | `hosting-and-backend-migration-acceptance` (text snapshot) | description |
| `src/lib/admin/history.ts`, `images.ts`, `subscriptionTags.ts`, `subscriptions.ts`, `taskLinks.ts`, `taskMove.ts`, `taskNotes.ts`, `taskTags.ts`, `taskTime.ts`, `taskOverview.ts`, `taskSprints.ts` | change | grep of the messages | the 21 specs in Step 2 | full stops |
| `KnowledgeBase.tsx`, `UsageLine.tsx`, `notes.module.css` | change | opened | 12 Ask / study / usage specs | switch and strip |
| `src/lib/admin/notes.ts`, `postImages.ts` | read-only | already end in a full stop | none | the design lists `notes.ts`; nothing to change |
| `TagParts.tsx` (`TagForm` keeps its required `submitLabel`), `SubscriptionTagManager.tsx`, `SpendingCards.tsx`, `TaskNotes.tsx`, `NoteList.tsx`, `BottomBarPicker.tsx`, `taskMove.ts` (other keys) | don't-touch | buttons already use `addLabel`; form names are not buttons | none | D5, D7 |
| `e2e/admin-wording-and-knowledge-base.spec.ts` | add | path free | none | the feature's rows |
| the older specs named in each Step | change | grep of old words | n/a | locator and word updates only |

## Safety facts

| Change | Safety fact | Level reached (1–5) | Proof |
| ------ | ----------- | ------------------- | ----- |
| Message constants gain a full stop | No component renders these constants as a button, label or heading | 3 | grep before editing (Step 2 Stop-if) |
| Bottom bar "Save" stays | Ten specs read it | 4 | `git grep` of `pick(page, "Save")` |
| Segmented control restyle | Group name, order, `aria-pressed` and handler stay | 4 | `KnowledgeBase.tsx` opened; E2E-11 |

**Risks**: a spec that matches an old word exactly fails until edited (Steps list them; a grep of `e2e/` found them at spec time); the track token may not reach 4.5 : 1 (Step 3 Stop-if); "Save" in `cms-autosave` and `cms-editor-save-state` may be a post's Save, not the profile's (test author checks each click).
**Before merge**: E2E-11 contrast in both themes at 375 px (in the rows).
