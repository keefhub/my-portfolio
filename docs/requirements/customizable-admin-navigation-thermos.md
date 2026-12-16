# Thermos record: customizable-admin-navigation

## Round 1

Reports: `.run-logs/customizable-admin-navigation/thermos-1-bugs.md` (bugs/security: no blocking), `.run-logs/customizable-admin-navigation/thermos-1-quality.md` (code quality: 3 blocking).

| Id | Finding | Class | Why | Outcome |
| --- | --- | --- | --- | --- |
| Q1 | `BottomBarPicker.tsx`: the not-saved alert is set and never cleared, so it stays through later edits and re-saves | blocking | Marked blocking by the quality reviewer; also raised as a note by the bugs reviewer | open |
| Q2 | After a failed read the picker silently offers the default bar with Save enabled, so a save overwrites a stored choice the owner never saw, and the owner is not told the read failed | blocking | Marked blocking; a regression risk to the owner's stored choice (data overwritten unseen); raised by both reviewers | open |
| Q3 | The bottom-sheet shell (scrim, dialog, close button, focus on mount, Escape) is written twice: `MenuSheet` in `PanelNav.tsx` and `BottomBarPicker.tsx` | blocking | Markup and logic duplicated across files the branch adds or changes | open |
| N1 | `AdminPanel.tsx` holds the picker state, notice and focus return (a second job); the notice is an unstyled status that lingers | note | Quality note | note |
| N2 | `useBottomBar.save` redundant branching; ok-result shape written in three places | note | Quality note | note |
| N3 | Section label lookup duplicated; `BAR_ICONS` a second per-section table | note | Quality note | note |
| N4 | `bottomBarStore.ts` re-derives `SectionId` (kept deliberately: importing `sections.ts` there breaks E2E-24 of the panel shell spec); a cast in `checkBarChoice` | note | Quality note | note |
| N5 | `BAR_MESSAGES.empty` appears unused; BAR_MIN/BAR_MAX mirrored as SQL literals without a comment | note | Quality note | note |
