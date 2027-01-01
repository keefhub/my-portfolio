# Customizable admin navigation: decomposition

- **Intent:** `docs/requirements/customizable-admin-navigation-intent.md`
- **Date:** 2026-12-16

## Restatement

The owner picks 1 to 4 sections for the phone's bottom bar (saved once, the same on every device), and the desktop side menu and phone Menu sheet list the sections under the headings "Site content" and "Personal"; this matches intent §1.

## Impact analysis

### Touched modules

| Path | read / write | Why |
| --- | --- | --- |
| `src/lib/admin/sections.ts` | write | Group of each section; the `onBar` flags become only the default bar |
| `src/app/components/admin/PanelNav.tsx` | write | `SectionList` (shared by `SideMenu` and `MenuSheet`) gets two headings; `BottomBar` reads the saved choice; the picker is reached from the Menu sheet |
| `src/lib/server/` (new store, SQL, first-use step) | write | One-row settings store, following `subscriptionIncomeSql.ts` / `subscriptionIncomeStore.ts` |
| `src/app/api/admin/` (new route) | write | Owner-only read and save of the bar choice, owner check first |
| `supabase/migrations/` | write | One new migration for the one-row table |
| `e2e/cms-panel-shell.spec.ts` and other specs asserting the flat menu or fixed bar | write | Updated for groups and default |
| `CLAUDE.md`, `Reference.md` | write | Route table row, content-storage paragraph, stand-in key |
| `src/lib/auth.ts`, `src/lib/admin/access.ts` | read | Owner check reused, not changed |
| public pages, Publish, global search | none | Hard constraint: untouched |

### New surface

Persisted today: nothing about the bar (it is the `onBar` flags in code). New: a one-row table (for example `admin_bar_choice`, 1 to 4 ordered section ids), a new owner-only route under `/api/admin/` (GET, PUT), a stand-in key, a picker reached from the Menu sheet, and headed groups in the side menu and Menu sheet.

### Migration risk

None for stored data: the table is new, created by a migration and on first use with `if not exists`. No row means the default bar (Overview, Profile, Posts, Images).

### What already covers part of this

`ADMIN_SECTIONS`, `SideMenu`, `MenuSheet`, `BottomBar` and `SectionList` already render the sections, counts and current-section highlight. The monthly income feature is the precedent for a one-row owner-only setting. Nothing in `docs/features/` covers grouping or a custom bar.

## Slices

| Slug | Title | User goal | Intent lines served | Scenarios (est.) | Depends on | Needs (intent §4) |
| --- | --- | --- | --- | --- | --- | --- |
| `group-admin-menu-sections` | Group the menu sections under two headings | Find a section by its heading in the desktop menu and the phone Menu sheet | §1 (second half), §2.4 groups rules, §5 reachable, counts and highlight; DoD 1, 2, 9 | 4 | none | None |
| `choose-phone-bottom-bar` | Choose the phone's bottom bar sections | Pick 1 to 4 sections and their order, save, and see them on the bar on every device | §1 (first half), §2.4 bar rules, §5 owner-only, public site unchanged, Menu last, 1 to 4, no new dependency; DoD 3, 4, 5, 6, 8 | 8 | none (the default bar is its own scenario) | The one-row Supabase store and owner-only route (§4 row 4) |
| `bottom-bar-falls-back-safely` | Bottom bar falls back when the choice cannot be read or saved | Never lose the bar: default on a failed read, a clear message and an unchanged bar on a failed save | §2.4 fall-back and failed-save rules, §2.5, §5 last-but-one; DoD 7 | 3 | `choose-phone-bottom-bar` | None |

## Run order

| # | Slug | Why here | Status |
| --- | --- | --- | --- |
| 1 | `group-admin-menu-sections` | Independent and smallest; settles the grouped `SectionList` and updates the layout tests before the bar changes | written |
| 2 | `choose-phone-bottom-bar` | Carries the table, the route and the picker; needs the Menu sheet in its grouped form | written |
| 3 | `bottom-bar-falls-back-safely` | Failure paths need the read and save of slice 2 to exist | written |

## Coverage of the intent

| Intent line (§5 constraint or §6 definition of done) | Slice(s) |
| --- | --- |
| §5 Only the signed-in owner can read or change the bar choice; no public page reads it | `choose-phone-bottom-bar` |
| §5 Public site unchanged, nothing published or tracked by Publish | `choose-phone-bottom-bar`, `group-admin-menu-sections` |
| §5 Every section always reachable from side menu and Menu sheet | `group-admin-menu-sections`, `choose-phone-bottom-bar` |
| §5 Counts and current-section highlight kept | `group-admin-menu-sections` |
| §5 Bar has 1 to 4 sections, Menu always last | `choose-phone-bottom-bar` |
| §5 Unreadable choice shows default; failed save changes nothing and says so | `bottom-bar-falls-back-safely` |
| §5 No new dependency, setting or outside service | `choose-phone-bottom-bar` (stand-in key only, no new setting name) |
| DoD 1 Desktop headings and order | `group-admin-menu-sections` |
| DoD 2 Menu sheet headings | `group-admin-menu-sections` |
| DoD 3 Default bar with no saved choice | `choose-phone-bottom-bar` |
| DoD 4 Pick 1 to 4 and order, bar shows them then Menu | `choose-phone-bottom-bar` |
| DoD 5 Saved choice shows after reload and in another browser | `choose-phone-bottom-bar` |
| DoD 6 Zero or more than four cannot be saved | `choose-phone-bottom-bar` |
| DoD 7 Unreadable shows default; failed save says so and bar unchanged | `bottom-bar-falls-back-safely` |
| DoD 8 Route refuses a request without the owner's sign-in; public pages unchanged | `choose-phone-bottom-bar` |
| DoD 9 Counts and highlight after regrouping | `group-admin-menu-sections` |

## Decisions

1. [auto] Where the owner picks the bar: a "Customize bottom bar" entry in the Menu sheet that opens the picker (list of all sections with add, remove and move up and down, and Save). Why: intent §8 leaves it open; the Menu sheet is the phone's only settings-like surface and needs no new route in the panel.
2. [auto] Stored shape: one row holding an ordered list of 1 to 4 section ids, validated on the server against the section list. Why: smallest store matching the income precedent; the last save wins (intent §8).
3. [auto] The picker is phone-only in reach (Menu sheet); the desktop side menu is unchanged apart from headings. Why: intent §1 and non-goals rule out customizing the side menu.
4. [auto] The `onBar` flags stay as the default bar, not removed. Why: DoD 3 and the unreadable-choice rule both need today's default.
5. [auto] A saved section id that no longer exists is dropped when reading; if none remain, the default shows. Why: keeps the bar within 1 to 4 and the section list reachable.
6. [auto] Menu is not a stored item; the bar always renders it last. Why: it cannot be removed (intent §2.4).
7. [auto] Three slices, not two: failure handling is its own slice. Why: it is separately actable (read fails, save fails) and keeps slice 2 within sizing.
8. [human: intent §2.4] Groups are fixed: "Site content" (Overview, Profile, Experience, Projects, Certifications, Tech stack, Posts, Images) and "Personal" (Knowledge base, Tasks, Subscriptions).
9. [human: intent §4] The store is a new Supabase table added by a migration and on first use, read and written through a new owner-only route under `/api/admin/`; no dependency, setting or outside service.
10. [auto] Tests: the feature's own e2e specs update the layout assertions of `e2e/cms-panel-shell.spec.ts` where they assert the flat menu or the fixed bar. Why: intent §8.

## Human-only

- Checking the new layout on the owner's real phone and desktop after the merge to `develop` (SIT).

## Rejected splits

- Desktop grouping and Menu sheet grouping as two slices: they share `SectionList`, so one change serves both and neither is separately sensible.
- A "store and route" foundation slice followed by a "picker" slice: the first has nothing the owner can act out in the app.
- Picker UI and bar rendering as two slices: a picker that changes nothing visible, or a bar with no way to change it, cannot be acted out.

## Open findings

None.
