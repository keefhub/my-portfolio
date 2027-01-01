# Admin Top Bar, Menu And Overview Status Labels — Impact

> Spec: [spec.md](spec.md). Date: 2026-12-20.

## Files

| Path | Class | Verified | Callers affected | Why |
| ---- | ----- | -------- | ---------------- | --- |
| `src/app/components/admin/AdminPanel.tsx` | change | opened; header at line 210, side/main siblings | none (only `src/app/bright-warm-greenhouse/page.tsx` imports it) | sticky bar, possible wrapper for side + main |
| `src/app/components/admin/PublishButton.tsx` | change | opened; only `AdminPanel.tsx` imports it (`git grep`) | none | status beside the button |
| `src/app/components/admin/PublishStatus.tsx` | read-only | opened; lines move by CSS only | none | provider and lines unchanged |
| `src/app/components/admin/PanelNav.tsx` | change | opened; `SectionList` used by `SideMenu` and `MenuSheet` only | `AdminPanel.tsx` | icons from `BAR_ICONS` |
| `src/app/components/admin/StatusLabel.tsx` | change | opened; only `PublishButton.tsx` imports it | `PublishButton.tsx` (default `as` keeps it unchanged) | three kinds, count pill, `as` |
| `src/app/components/admin/controls.module.css` | change | opened; has `.error`, `.status`, `.icon`, no `.countPill` | `formParts.tsx`, `StatusLabel.tsx` | add `.countPill` |
| `src/app/components/admin/MyTasksCard.tsx` | change | opened; only `Overview.tsx` imports it | `overview-my-tasks-card.spec.ts` E2E-14 pins its imports | heading becomes a status label |
| `src/app/components/admin/Overview.tsx` | read-only | opened; order of parts stays | none | no edit needed |
| `src/app/components/admin/panel.module.css` | change | opened; top bar, menu, publish and `myTasks*` rules | many components share the file's `.card*`, `.text`, `.heading`: those rules are untouched | layout rules |
| `src/lib/admin/taskOverview.ts` | change | opened; `countText` used only by `MyTasksCard.tsx` (`git grep`) | `loadMyTasks.ts` imports other names | remove dead `countText` |
| `e2e/admin-shell-and-overview.spec.ts` | add | `git ls-files` shows none | none | the slice's rows |
| `e2e/cms-publish-tracking.spec.ts` | change | opened lines 509–585: E2E-12 requires horizontal overlap of text and button | E2E-12 geometry only; E2E-14 (375 px, |Δy| ≤ 80) still holds | status now beside (D3) |
| `e2e/overview-my-tasks-card.spec.ts` | change | opened lines 716–771: E2E-14 pins `targetsOf(cardFile)` | E2E-14 only | import list (D3) |
| `e2e/owner-google-sign-in.spec.ts`, `e2e/hosting-and-backend-migration-acceptance.spec.ts` | read-only | exact-text `T_OWNER` constants; text and DOM order kept (D9) | run in Verify | no edit expected |
| `e2e/cms-panel-shell.spec.ts`, `e2e/group-admin-menu-sections.spec.ts` | read-only | E2E-12 / E2E-22 read Publish's top (<80, <120) and Sign out's x | run in Verify | no edit expected |
| `src/app/globals.css`, `formParts.tsx`, `ThemeProvider.tsx`, `src/app/api/**`, `src/lib/server/**`, `supabase/**`, `package.json` | don't-touch | not needed | none | out of scope |

## Safety facts

| Change | Safety fact | Level reached (1–5) | Proof |
| ------ | ----------- | ------------------- | ----- |
| Sticky top bar | Older specs still click every control | 2 | E2E-03 plus the Verify runs of `cms-panel-shell` and `group-admin-menu-sections`; Stop-if names the covered-control case |
| Sticky in a grid | A sticky grid item is bounded by its grid area | 3 | CSS Grid rule; Step 1 Notes name the wrapper fix; E2E-03 observes it |
| `StatusLabel` gains `as` and `count` | `PublishButton` renders as before | 3 | defaults keep `p` and no count; `admin-type-and-status-styles` E2E-08/09 re-run in Step 2 |
| Pill after a literal space | Older specs read "Overdue 1" from the `h4` | 3 | `overview-my-tasks-card.spec.ts` run whole in Step 2 |
| Remove `countText` | No other caller | 4 | `git grep countText` shows `MyTasksCard.tsx` and `taskOverview.ts` only |

**Risks**: the sticky bar covering a control under a scroll (`panel.module.css`; Step 1 Stop-if); Publish on its own row pushing it past 120 px at 375 px (`cms-panel-shell` E2E-22; Step 1 Stop-if); contrast of warning and success on the dark surface (E2E-08, Step 2 Stop-if).
**Before merge**: E2E-01, E2E-03, E2E-06 and E2E-08 are rows; the whole-panel text-order specs run in Step 1's Verify.
