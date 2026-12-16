# Thermos record: customizable-admin-navigation

## Round 1

Reports: `.run-logs/customizable-admin-navigation/thermos-1-bugs.md` (bugs/security: no blocking), `.run-logs/customizable-admin-navigation/thermos-1-quality.md` (code quality: 3 blocking).

| Id | Finding | Class | Why | Outcome |
| --- | --- | --- | --- | --- |
| Q1 | `BottomBarPicker.tsx`: the not-saved alert is set and never cleared, so it stays through later edits and re-saves | blocking | Marked blocking by the quality reviewer; also raised as a note by the bugs reviewer | fixed in e2f6200 (narrowed: the alert clears at the start of each Save and shows again on a second failure; locked E2E-04/05 keep it visible while picks change) |
| Q2 | After a failed read the picker silently offers the default bar with Save enabled, so a save overwrites a stored choice the owner never saw, and the owner is not told the read failed | blocking | Marked blocking; a regression risk to the owner's stored choice (data overwritten unseen); raised by both reviewers | fixed in ccaefe5 |
| Q3 | The bottom-sheet shell (scrim, dialog, close button, focus on mount, Escape) is written twice: `MenuSheet` in `PanelNav.tsx` and `BottomBarPicker.tsx` | blocking | Markup and logic duplicated across files the branch adds or changes | fixed in 40f883f (first attempt refused by an unrelated acceptance-test flake, E2E-ACC-08, corrected in 72c31d4) |
| N1 | `AdminPanel.tsx` holds the picker state, notice and focus return (a second job); the notice is an unstyled status that lingers | note | Quality note | note |
| N2 | `useBottomBar.save` redundant branching; ok-result shape written in three places | note | Quality note | note |
| N3 | Section label lookup duplicated; `BAR_ICONS` a second per-section table | note | Quality note | note |
| N4 | `bottomBarStore.ts` re-derives `SectionId` (kept deliberately: importing `sections.ts` there breaks E2E-24 of the panel shell spec); a cast in `checkBarChoice` | note | Quality note | note |
| N5 | `BAR_MESSAGES.empty` appears unused; BAR_MIN/BAR_MAX mirrored as SQL literals without a comment | note | Quality note | note |

## Round 2

Reports: `.run-logs/customizable-admin-navigation/thermos-2-bugs.md` (no blocking; note 1 is B1), `.run-logs/customizable-admin-navigation/thermos-2-quality.md` (1 blocking).

| Id | Finding | Class | Why | Outcome |
| --- | --- | --- | --- | --- |
| B1 | `BottomBarPicker.tsx`: while the stored bar is loading (or re-loading after Retry) the picker shows the default bar with Up/Down/Remove/Add live; edits set `touched`, so once the read lands the picks are edits of the default and an enabled Save overwrites a stored choice the owner never saw | blocking | Marked blocking by the quality reviewer, noted by the bugs reviewer; the owner's stored choice can be overwritten unseen | open: the fix needs the locked E2E-03 of `bottom-bar-falls-back-safely` and its Decisions 1-2 (controls usable while loading; a touched pick is never replaced) changed, which needs the owner's ruling (spec writer report `.run-logs/bottom-bar-falls-back-safely/reports/spec-revise-feature-a7.json`) |
| B2 | `AdminPanel.tsx` 282-289: Escape during an in-flight save closes the picker; when the save resolves, `closePicker` runs again, steals focus to the Menu button and shows "Bottom bar saved" after the picker is gone | blocking | An async result that overwrites newer state (the owner already closed the picker) | fixed in eace6fb |
| N6 | Save reuses `styles.sheetClose` | note | Quality note | note |
| N7 | `bottomBarClient.ts` re-lists the `BarProblem` union; message strings duplicated (extends N5) | note | Quality note | note |
| N8 | Redundant save branch in `useBottomBar.ts` (N2 unchanged) | note | Quality note | note |
| N9 | Picker state, notice, focus return and retry-on-open logic in `AdminPanel.tsx` (N1 continued) | note | Quality note | note |
| N10 | `bottomBarStore.ts` `SectionId` derived (N4 unchanged) | note | Quality note | note |

Result: stop (B1 open: its fix changes a locked behaviour assertion; owner ruling needed)
