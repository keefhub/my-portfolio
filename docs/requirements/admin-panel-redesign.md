# Admin panel redesign: decomposition

- **Intent:** `docs/requirements/admin-panel-redesign-intent.md`
- **Date:** 2026-12-20

## Restatement

Restyle the owner-only admin panel so every screen has a clear reading order, boards and lists show only their items with adding and changing in a window on top, and the same idea looks and reads the same everywhere, with no change to what the panel does, stores or publishes and none to the public site (intent §1).

## Impact analysis

### Touched modules

| Path | read / write | Why |
| --- | --- | --- |
| `src/app/globals.css` (admin token block keyed on `html:has([data-admin-root])`) | write | Three status colour tokens, type scale, one error style; palette otherwise untouched |
| `src/app/components/admin/panel.module.css`, `taskBoard.module.css`, `subscriptions.module.css`, `notes.module.css`, `entryList.module.css` | write | Headings, button kinds, hover/focus layer, modal and bottom sheet, lanes, chips, toolbar |
| `src/app/components/admin/AdminPanel.tsx`, `PanelNav.tsx`, `PublishButton.tsx`, `PublishStatus.tsx` | write | Top bar, side menu icons, Publish as the only ink-filled button |
| `Overview.tsx`, `MyTasksCard.tsx` | write | Overview layout, section cards, Overdue / Due this week / In progress status labels |
| `TaskModal.tsx` (shell), `TaskForm.tsx`, `TaskPanel.tsx`, `TaskBoard.tsx`, `BoardColumn.tsx`, `NameForm.tsx`, `TagManager.tsx`, `TaskTagsEditor.tsx` | write | Shared window reused for forms; board lanes, add row, due labels |
| `ListEditor.tsx`, `ExperienceEditor.tsx`, `ProjectsEditor.tsx`, `CertificationsEditor.tsx`, `TechStackEditor.tsx`, `BlogPostsEditor.tsx`, `NotesEditor.tsx`, `NoteForm.tsx` | write | Create/edit forms move into the window |
| `SubscriptionsSection.tsx`, `SubscriptionEntry.tsx`, `SubscriptionIncome.tsx`, `SubscriptionTagManager.tsx`, `SubscriptionTotals.tsx`, `SpendingArea.tsx`, `SpendingCards.tsx`, `MonthlySpending.tsx`, `SpendingOffsets.tsx`, `YearlySpending.tsx`, `YearlySpendingBars.tsx` | write | Order (toolbar, totals, subscriptions, then charts), forms in windows, interactive yearly chart |
| `KnowledgeBase.tsx`, `UsageLine.tsx`, `NoteList.tsx` | write | Segmented area switch, quiet usage strip |
| `AssistantChat.tsx` (one-line description only) | write | Wording only |
| `e2e/*.spec.ts` (about 45 references) | write | Read new words or open a form's window first; same behaviour checked, none deleted, skipped or loosened |
| `src/lib/admin/*` rules (taskDue, subscriptionRenewal, spendingFigures) | read | Figures and rules stay as they are |
| `src/app/api/**`, `src/lib/server/**`, `supabase/**`, public pages | none | Hard constraint: untouched |

### New surface

No storage, table, route, migration, setting or dependency. New: three status colour tokens (light and dark) and a type-scale/button-kind/error-style set in the admin token block; one shared form window component built on the `TaskModal` shell (bottom sheet under 640 px); a month choice with arrow keys and a "Show all months" list on the yearly chart. All are in-browser only.

### Migration risk

None. No stored data is read or written differently.

### What already covers part of this

`TaskModal` dialog shell, `BottomSheet`/`PickerSurface`, `LeaveGuard` (discard prompt), `MyTasksCard` and `taskDue` rules, `lucide-react` icons, `recharts` yearly bars. They are reused; the proposal prototype (`prototype.patch`) is a reference only.

## Slices

| Slug | Title | User goal | Intent lines served | Scenarios (est.) | Depends on | Needs (intent §4) |
| --- | --- | --- | --- | --- | --- | --- |
| `admin-type-and-status-styles` | Shared type, button kinds and status styles | Each screen has a clear page title, buttons look like what they do, and every error and status reads clearly in both themes | §1; §2.1; §5 contrast, colour-not-alone, tokens; §6 page title and Publish only ink-filled (partly), error style | 5 | none | None |
| `admin-shell-and-overview` | Top bar, menu and Overview status labels | The owner sees Publish stand out, a menu with icons, and Overdue, Due this week and In progress at a glance | §2.2; §6 look of Overview and phone screens, My tasks colours, Publish only ink-filled | 5 | `admin-type-and-status-styles` | Updating existing specs that read the old Overview, top bar and menu markup (approved, intent §4) |
| `admin-form-window` | Create and edit forms in a window | Adding or changing anything opens a window (bottom sheet on a phone) with "Save <thing>" and Cancel, that never closes on an outside tap | §2.4 window rules; §5 reachability, outside click, no test loosened; §6 window, outside click, list editor look | 8 | `admin-type-and-status-styles` | Updating about 45 existing spec references (approved) |
| `admin-task-board-look` | Task board lanes and due labels | The board shows only its tasks, with overdue and due-today work easy to spot | §2.2; §6 Tasks look, task card labels share My tasks colours | 4 | `admin-form-window` | None |
| `admin-subscriptions-layout` | Subscriptions order, toolbar and yearly chart | The first subscription is on the first phone screen; the yearly chart is explored month by month | §2.2; §2.4 chart and toolbar rules; §5 no sideways scroll; §6 Subscriptions order, yearly chart, toolbar, "Coming up soon" | 7 | `admin-form-window` | None |
| `admin-wording-and-knowledge-base` | Wording table and Knowledge base switch | The same action has the same word everywhere, and the Knowledge base switch and usage strip read well | §2.1; §2.4 wording; §6 wording, Knowledge base | 5 | `admin-form-window` | Updating existing spec references to new words (approved) |

## Run order

| # | Slug | Why here | Status |
| --- | --- | --- | --- |
| 131 | `admin-type-and-status-styles` | Carries the type scale, button kinds, status tokens and the one error style that every later slice uses | written |
| 132 | `admin-shell-and-overview` | Uses the shared styles; the Overview is the first screen the owner sees and shows the status labels the board reuses | written |
| 133 | `admin-form-window` | Highest risk and widest; the board, subscriptions and wording slices all assume forms are in a window | written |
| 134 | `admin-task-board-look` | Needs the window so the board shows only tasks; reuses the Overview's status labels | written |
| 135 | `admin-subscriptions-layout` | Needs the window so no form is open on the page; adds the interactive yearly chart | written |
| 136 | `admin-wording-and-knowledge-base` | Last: words must be applied once every form and button is in its final place, and spec updates are done once | written |

## Coverage of the intent

| Intent line (§5 constraint or §6 definition of done) | Slice(s) |
| --- | --- |
| §5 No public page, layout, feed or sitemap changes | all (guarded in each slice's checks) |
| §5 No new table, migration, route, setting, dependency | all |
| §5 No test deleted, skipped or loosened | `admin-form-window`, `admin-wording-and-knowledge-base` |
| §5 Every button and form reachable at 1440 and 375 px | `admin-shell-and-overview`, `admin-form-window`, `admin-subscriptions-layout` |
| §5 Outside click never closes a window | `admin-form-window` |
| §5 No sideways scroll at 375 px except the Subscriptions toolbar | `admin-form-window`, `admin-subscriptions-layout` |
| §5 Status and error text 4.5 : 1 in both themes | `admin-type-and-status-styles` |
| §5 Status never by colour alone | `admin-type-and-status-styles`, `admin-shell-and-overview`, `admin-task-board-look` |
| §5 Tokens only, no raw colours, no `dark:` | `admin-type-and-status-styles` and all |
| §6 Screens look like the proposal's Proposed captures | `admin-shell-and-overview`, `admin-form-window`, `admin-task-board-look`, `admin-subscriptions-layout`, `admin-wording-and-knowledge-base` |
| §6 One page title per screen; Publish only ink-filled | `admin-type-and-status-styles`, `admin-shell-and-overview` |
| §6 My tasks Overdue red / Due this week orange / In progress green | `admin-shell-and-overview` |
| §6 Task card labels match; "Coming up soon" warning colour | `admin-task-board-look`, `admin-subscriptions-layout` |
| §6 Forms open in a window with Save <thing> and Cancel; bottom sheet at 390 px | `admin-form-window` |
| §6 Outside click keeps window and text | `admin-form-window` |
| §6 Subscriptions toolbar, totals, subscriptions before charts, no open form | `admin-subscriptions-layout` |
| §6 Yearly chart month choice, "Show all months" | `admin-subscriptions-layout` |
| §6 Subscriptions toolbar one scrolling row at 390 px | `admin-subscriptions-layout` |
| §6 One error style, 4.5 : 1 | `admin-type-and-status-styles` (applied to window errors in `admin-form-window`) |
| §6 Wording table | `admin-wording-and-knowledge-base` |
| §6 Knowledge base segmented switch, usage strip | `admin-wording-and-knowledge-base` |
| §6 `npm run build` and each slice's spec pass | all |

## Decisions

1. [auto] Number of slices: six, one more than the proposal's five phases, by splitting its phase 4 (Task board and Subscriptions). Why: they are separate screens the owner can act out alone, and each stays under the sizing tests.
2. [auto] Phase 1 as a slice: kept as a user-visible slice (page titles, button kinds, error style, status tokens applied on at least the existing screens), not a tokens-only foundation. Why: the owner can see and test it, so it is not a layer-only split.
3. [auto] Form window: reuses the `TaskModal` shell and turns into a bottom sheet under 640 px in CSS; no dialog library. Why: [human: intent §8].
4. [auto] Order: window before task board and Subscriptions. Why: those screens must show only items, and the window is what lets the forms leave them.
5. [auto] Wording last: spec reference updates for the wording table happen once, in the final slice; earlier slices keep today's words except where a window needs a new button name. Why: avoids editing the same specs twice.
6. [auto] Spec updates for the form window: each existing spec that fills a form inline opens the window first and keeps the same assertions. Why: [human: intent §4].
7. [auto] Yearly chart month: opens on the current month, else the latest month with figures; empty month says "Nothing recorded". Why: [human: intent §2.4].
8. [auto] The prototype patch is a reference only; each change is re-derived with tests. Why: [human: intent §8].
9. [auto] Assistant change: one-line description reworded in the wording slice only; no behaviour change. Why: [human: intent §3].
10. [auto] Status colours: three tokens (red, orange, green) for light and dark in the admin token block; the rest of the palette is unchanged. Why: [human: intent §3, §5].

## Human-only

- The owner's look at the result on SIT, at a desk and on a phone, in both themes: whether it matches the proposal is a judgement only the owner makes.

## Rejected splits

- One slice per screen (Overview, Tasks, Subscriptions, list editor, Knowledge base, phone): dropped because the forms-in-a-window change cuts across all of them and would be done five times.
- Tokens and styles as a standalone foundation slice with no visible change: dropped as a layer-only split; the chosen slice 1 also applies titles, buttons and the error style to the screens.
- Separate slices for the window shell and for moving each form: dropped, because the shell alone could not be acted out in the app.

## Open findings

Non-blocking notes from the story review (`.run-logs/admin-panel-redesign/reports/story-review-goal-a1.json`), left for the spec stage:

- `admin-wording-and-knowledge-base`: the Assistant's description reword rests on intent §3 (its one-line description), which the slice row does not cite.
- `admin-task-board-look` and `admin-subscriptions-layout` reuse the status colours and icons that `admin-shell-and-overview` puts on the Overview, but list only `admin-type-and-status-styles` under Depends on; the run order already puts them after it.
- `admin-shell-and-overview` updates existing e2e specs under intent §4, while its Needs column says None.
