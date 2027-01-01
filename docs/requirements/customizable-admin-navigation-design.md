# Design: customizable-admin-navigation

Status: reviewed
Intent: docs/requirements/customizable-admin-navigation-intent.md
Decomposition: docs/requirements/customizable-admin-navigation.md

## Shape in one paragraph

The section registry `ADMIN_SECTIONS` of `src/lib/admin/sections.ts` stays the one list of the panel's sections. The
first slice gives every section a required `group` and adds the fixed table of the two groups, `SECTION_GROUPS`
("Site content", then "Personal"), with one helper, `groupedSections`, that the one shared `SectionList` of
`PanelNav.tsx` renders. `SideMenu` and `MenuSheet` already share `SectionList`, so both get the headings at once, and
the counts (`countLabel`) and the current mark (`aria-current`) stay where they are. The second slice stores the bar
choice as one private row, following the monthly income precedent exactly: SQL in `bottomBarSql.ts`, one service with
its own first-use step in `bottomBarStore.ts`, one owner-only route `/api/admin/bottom-bar/`, one browser store
`bottomBarClient.ts`, one browser hook `useBottomBar.ts` held by `AdminPanel.tsx`. Every rule about a bar (1 to 4,
no repeat, only known sections, the default from the `onBar` flags, the words the owner sees) is one client-safe
module, `src/lib/admin/bottomBar.ts`, run by the picker, the hook, the browser store and the server alike. `BottomBar`
renders the list it is handed and always ends with Menu; `Menu` is never a stored or offered item. The picker
(`BottomBarPicker.tsx`) is opened from a "Customize bottom bar" button in the Menu sheet. The third slice adds the
visible failure handling on the same hook and picker; it builds no second reader or saver.

Nothing here touches a public page, Publish, global search, the menu counts' loaders or any section's own screen.

## Modules

- `src/lib/admin/sections.ts` (existing, changed by `group-admin-menu-sections`): the section registry. Gains
  `SECTION_GROUPS` (`[{ id: "site", heading: "Site content" }, { id: "personal", heading: "Personal" }] as const`),
  `SectionGroupId` derived from it, a required `group: SectionGroupId` on `AdminSection` (so a section left without a
  group is a compile error), and `groupedSections(sections)`. `onBar` stays and now means only "on the default bar"
  (decomposition decision 4). May import: nothing. Must not import: `react`, `server-only`, `@/lib/server/`, any
  client module.
- `src/app/components/admin/PanelNav.tsx` (existing, changed by the first two slices): `SectionList` renders
  `groupedSections(sections)`: inside the one `<nav aria-label="Admin sections">`, each group is a heading element
  followed by its own `<ul aria-labelledby=…>` of the same rows as today (button, `aria-current`, count). `BottomBar`
  takes `bar: readonly SectionId[]` and renders exactly those sections in that order, then Menu; it no longer filters
  on `onBar`. `BAR_ICONS` becomes a full `Record<SectionId, LucideIcon>` because any section can now sit on the bar.
  `MenuSheet` gains an `onCustomize` prop that renders a "Customize bottom bar" button after the groups and before
  the footer (Sign out). May import: `react`, `lucide-react`, `@/lib/admin/counts`, `@/lib/admin/sections`,
  `./panel.module.css`. Must not import: `@/lib/admin/bottomBarClient`, `./useBottomBar`, `@/lib/server/`.
- `src/lib/admin/bottomBar.ts` (added by `choose-phone-bottom-bar`): the client-safe rules of the bar. `BAR_MIN = 1`,
  `BAR_MAX = 4`; `DEFAULT_BAR: readonly SectionId[]` derived from `ADMIN_SECTIONS.filter((s) => s.onBar)` (Overview,
  Profile, Posts, Images); `BarProblem = "bar-empty" | "bar-too-many" | "invalid"`; `checkBarChoice(value: unknown)`
  → `{ ok: true; sections: SectionId[] } | { ok: false; problem: BarProblem }` (not a list, a non-string, an unknown
  id or a repeat is `invalid`; none is `bar-empty`; more than 4 is `bar-too-many`); `usableBar(value: unknown)` →
  `SectionId[] | null` (a stored value read back: not a list is null; unknown ids and repeats dropped; more than 4
  cut to the first 4; nothing left is null); `shownBar(choice: readonly SectionId[] | null)` → the choice, or
  `DEFAULT_BAR` when null; `canAdd(choice)`; `moveInBar(choice, index, by)`; `BAR_PROBLEM_MESSAGES:
  Record<BarProblem, string>` and `BAR_MESSAGES` (`saved`, `limitReached` = "The bar holds at most 4 sections",
  `empty` = "Choose at least 1 section for the bar", and from `bottom-bar-falls-back-safely` `notSaved`). May import:
  `./sections`. Must not import: `react`, `server-only`, `@/lib/server/`, any client module.
- `src/lib/admin/bottomBarClient.ts` (added by `choose-phone-bottom-bar`): the only caller of
  `/api/admin/bottom-bar/`. `createHttpBottomBarStore(url?)` → `{ read(): Promise<SectionId[] | null>; save(sections):
  Promise<SectionId[]> }`; a 400 with a `BarProblem` throws `BottomBarRejected`; any other non-200 or a reply that
  fails `usableBar`/`checkBarChoice` throws `requestFailure()`. May import: `./bottomBar`, `./sections`,
  `./restClient`, `./wire`. Must not import: `react`, `@/lib/server/`.
- `src/lib/server/bottomBarSql.ts` (added by `choose-phone-bottom-bar`): `BOTTOM_BAR_SCHEMA_STATEMENTS` (the same
  statements as the migration: `create table if not exists admin_bottom_bar (id smallint primary key check (id = 1),
  sections text[] not null check (cardinality(sections) between 1 and 4), updated_at timestamptz not null default
  now())` and `alter table admin_bottom_bar enable row level security`), `BOTTOM_BAR_READ_SQL`,
  `BOTTOM_BAR_REPLACE_SQL` (upsert on `id = 1`, returning `sections`). Section ids are checked in the app, not by a
  column check, so a section added to the panel later needs no migration. May import: `server-only`.
- `src/lib/server/bottomBarStore.ts` (added by `choose-phone-bottom-bar`): `createBottomBarService()` with `read()` →
  `SectionId[] | null` (no row, or a stored value `usableBar` rejects, is null) and `replace(body)` → `{ sections } |
  { problem: BarProblem }` (the body must be exactly `{ sections }`, else `invalid`; then `checkBarChoice`). Its own
  `ownSchemaRunner` step `adminBottomBar`, marker `adminBottomBarUnreachable`, code `ADMIN_BOTTOM_BAR`; stand-in key
  `admin_bottom_bar`; one `standInWriteQueue`. The last save wins. May import: `server-only`,
  `@/lib/admin/bottomBar`, `@/lib/admin/sections`, `@/lib/admin/wire`, `@/lib/server/database`,
  `@/lib/server/standin`, `@/lib/server/bottomBarSql`. Must not import: `@/lib/auth`, any other store, `process.env`.
- `src/app/api/admin/bottom-bar/route.ts` (added by `choose-phone-bottom-bar`): owner-only `GET` → 200
  `{ sections: SectionId[] | null }` and `PUT` with the body `{ sections }` → 200 `{ sections }`, 400 `bar-empty`,
  `bar-too-many` or `invalid`, 503 `unavailable` through `guarded`; `export const dynamic = "force-dynamic"`. Built
  exactly as `src/app/api/admin/subscriptions/income/route.ts`: `ownerRefusal(getPanelState)` once, each handler
  starts with `const refused = await refusal();` before the body or the service. May import: `@/lib/auth`
  (`getPanelState`), `@/lib/server/adminRoute`, `@/lib/server/bottomBarStore`.
- `src/app/components/admin/useBottomBar.ts` (added by `choose-phone-bottom-bar`): the one browser state of the bar.
  Answers `load` (`loading` | `ready` | `failed`), `shown: readonly SectionId[]` (`shownBar` of the saved choice;
  `DEFAULT_BAR` while loading or failed), `saving`, `retry()` and `save(sections)` → `{ ok: true } | { ok: false;
  message }`. Reads once on mount. Every read and save takes a sequence number, and a read whose number is older
  than the latest read or save is ignored, so a slow first read can never overwrite a newer save. One save at a time
  (a `useRef` lock, as `useSubscriptionIncome`). A failed save leaves `shown` as it was. May import: `react`,
  `@/lib/admin/bottomBarClient`, `@/lib/admin/bottomBar`, `@/lib/admin/sections`. Must not import: `@/lib/server/`.
- `src/app/components/admin/BottomBarPicker.tsx` (added by `choose-phone-bottom-bar`): the picker dialog
  (`role="dialog"`, name "Customize bottom bar", focus to its first control, Escape and Close discard the picks). It
  starts from the `shown` bar handed in, lists the choice with Move up, Move down and Remove buttons (text names for
  a screen reader), and the sections not in the choice under the two group headings through `groupedSections` with
  an Add button each; at 4 picks no Add is offered and `BAR_MESSAGES.limitReached` shows; Save with no pick shows
  `BAR_MESSAGES.empty` and sends nothing. Save calls the `onSave` prop (the hook's `save`). Menu is never listed.
  May import: `react`, `@/lib/admin/bottomBar`, `@/lib/admin/sections`, `./panel.module.css`. Must not import:
  `@/lib/admin/bottomBarClient`, `@/lib/server/`.
- `src/app/components/admin/AdminPanel.tsx` (existing, changed by `choose-phone-bottom-bar`): calls `useBottomBar()`
  once, hands `bar.shown` to `BottomBar`, and opens `BottomBarPicker` (closing the sheet) when the sheet's
  "Customize bottom bar" is chosen; while the bar's load is `failed`, opening the picker calls `retry()`.
- `src/app/components/admin/panel.module.css` (existing, changed): the group heading style (first slice) and the
  picker's layout (second slice), styled only against the admin tokens; 375 px wide with no sideways scroll.
- `supabase/migrations/20261216010000_admin_bottom_bar.sql` (added by `choose-phone-bottom-bar`): the two statements
  of `BOTTOM_BAR_SCHEMA_STATEMENTS`, each safe to run twice.

## Shared helpers

- `groupedSections` in `src/lib/admin/sections.ts`: `(sections: readonly AdminSection[]) => { group: { id, heading };
  sections: AdminSection[] }[]`, the groups in `SECTION_GROUPS` order, each holding its sections in registry order.
  Used by: `group-admin-menu-sections`, `choose-phone-bottom-bar`.
- `DEFAULT_BAR` in `src/lib/admin/bottomBar.ts`: the default bar, read from the `onBar` flags; the only place the
  default is worked out. Used by: `choose-phone-bottom-bar`, `bottom-bar-falls-back-safely`.
- `checkBarChoice` in `src/lib/admin/bottomBar.ts`: the save rule, run by the picker before sending and by the server
  before storing. Used by: `choose-phone-bottom-bar`, `bottom-bar-falls-back-safely`.
- `usableBar` and `shownBar` in `src/lib/admin/bottomBar.ts`: what a stored value becomes on screen (unknown ids and
  repeats dropped, nothing usable is the default), run by the server's read, the browser store's reply check and the
  hook. Used by: `choose-phone-bottom-bar`, `bottom-bar-falls-back-safely`.
- `useBottomBar` in `src/app/components/admin/useBottomBar.ts`: the one read, save, retry and stale-read guard of the
  bar in the browser. Used by: `choose-phone-bottom-bar`, `bottom-bar-falls-back-safely`.
- `BAR_MESSAGES` and `BAR_PROBLEM_MESSAGES` in `src/lib/admin/bottomBar.ts`: every sentence about the bar the owner
  reads. Used by: `choose-phone-bottom-bar`, `bottom-bar-falls-back-safely`.
- Reused, not rebuilt: `ownerRefusal`, `guarded`, `problemReply`, `readBody`, `reply` of
  `src/lib/server/adminRoute.ts`; `ownSchemaRunner`, `clientFor`, `standInWriteQueue` of `src/lib/server/database.ts`;
  `readStandInList`, `writeStandInList` of `src/lib/server/standin.ts`; `request`, `readEnvelope`, `rejectIfRefused`,
  `Rejected` of `src/lib/admin/restClient.ts`; `isObject`, `hasOnlyKeys`, `requestFailure` of `src/lib/admin/wire.ts`;
  `countLabel` of `src/lib/admin/counts.ts`; `getPanelState` of `src/lib/auth.ts`. Used by: `group-admin-menu-sections`,
  `choose-phone-bottom-bar`, `bottom-bar-falls-back-safely`.

## Extension points

- Section groups: `src/lib/admin/sections.ts` `SECTION_GROUPS` and the required `group` field of `AdminSection`. A
  slice extends it by giving a new section its `group`; a section without one is a compile error, and a new group is
  one entry of `SECTION_GROUPS` with its heading. `SectionList` and the picker render groups only through
  `groupedSections`. Used by: `group-admin-menu-sections`, `choose-phone-bottom-bar`.
- Bar icons: `src/app/components/admin/PanelNav.tsx` `BAR_ICONS` (`Record<SectionId, LucideIcon>`). A slice extends
  it by adding the icon of a new section id; a missing icon is a compile error, so every section can sit on the bar.
  Used by: `choose-phone-bottom-bar`.
- Bar problem wording: `src/lib/admin/bottomBar.ts` `BAR_PROBLEM_MESSAGES` (`Record<BarProblem, string>`). A slice
  extends it by adding the problem code to `BarProblem` and its sentence; a code without a sentence is a compile
  error. The picker and the hook show problems only through it. Used by: `choose-phone-bottom-bar`,
  `bottom-bar-falls-back-safely`.
- Owner-only admin route (reused, recorded by subscription-tags-and-budget): `src/lib/server/adminRoute.ts`. The new
  route extends it by building `ownerRefusal(getPanelState)` once. Used by: `choose-phone-bottom-bar`.
- First-use schema step (reused, recorded by subscription-tags-and-budget): `src/lib/server/database.ts`
  `ownSchemaRunner`. The bar's table gets its own step `adminBottomBar`. Used by: `choose-phone-bottom-bar`,
  `bottom-bar-falls-back-safely` (its marker `adminBottomBarUnreachable` is how the tests make the choice unreadable).

## Loads

- The bar choice is read by `useBottomBar` only. Its failure state is `failed`: the bar shows `DEFAULT_BAR`, no error
  page and no banner (story `bottom-bar-falls-back-safely` assumption 2), and the stored choice is not overwritten.
  The way to try again without a reload: opening "Customize bottom bar" while `failed` calls `retry()`, and any
  successful save sets `ready`. No timer. A read overtaken by a newer read or by a save is ignored (sequence number).
- A save that fails leaves `shown` unchanged; the picker stays open with the owner's picks in order and shows
  `BAR_MESSAGES.notSaved` until a save succeeds or the picker is closed; Save can be chosen again at once.
- The menu counts keep their own load and failure state (`counts.ts`); the grouping adds no read.

## Boundaries

- B1: Only `src/app/api/admin/bottom-bar/route.ts` imports `@/lib/server/bottomBarStore`.
- B2: Under `src/`, the text `admin_bottom_bar` appears only in `src/lib/server/bottomBarSql.ts` and `src/lib/server/bottomBarStore.ts`.
- B3: Under `src/`, the text `/api/admin/bottom-bar/` appears only in `src/lib/admin/bottomBarClient.ts`.
- B4: `@/lib/admin/bottomBarClient` is imported only by `src/app/components/admin/useBottomBar.ts`, and `useBottomBar` only by `src/app/components/admin/AdminPanel.tsx`.
- B5: No file under `src/` outside `src/app/bright-warm-greenhouse/`, `src/app/components/admin/`, `src/app/api/admin/`, `src/lib/admin/` and `src/lib/server/` imports a module whose path contains `bottomBar` or `BottomBar`.
- B6: In `src/app/api/admin/bottom-bar/route.ts`, every exported `GET` and `PUT` handler's first statement is `const refused = await refusal();`, and the file does not contain `process.env`.
- B7: `src/lib/admin/bottomBar.ts` and `src/lib/admin/sections.ts` import nothing except, for `bottomBar.ts`, `./sections`.
- B8: Under `src/`, the texts `Site content` and `"Personal"` appear only in `src/lib/admin/sections.ts`.
- B9: Under `src/`, the texts `Choose at least 1 section for the bar` and `The bar holds at most 4 sections` appear only in `src/lib/admin/bottomBar.ts`.
- B10: Under `src/`, the word `onBar` appears only in `src/lib/admin/sections.ts`, `src/lib/admin/bottomBar.ts` and `src/app/components/admin/PanelNav.tsx`.

## Slices

### group-admin-menu-sections
Adds:
- `e2e/group-admin-menu-sections.spec.ts`
Changes:
- `src/lib/admin/sections.ts`
- `src/app/components/admin/PanelNav.tsx`
- `src/app/components/admin/panel.module.css`
- `e2e/cms-panel-shell.spec.ts`
- `Reference.md`
Uses: Section groups, `groupedSections`, `countLabel`. The bar keeps today's `onBar` filter in this slice.

### choose-phone-bottom-bar
Adds:
- `src/lib/admin/bottomBar.ts`
- `src/lib/admin/bottomBarClient.ts`
- `src/lib/server/bottomBarSql.ts`
- `src/lib/server/bottomBarStore.ts`
- `src/app/api/admin/bottom-bar/route.ts`
- `src/app/components/admin/useBottomBar.ts`
- `src/app/components/admin/BottomBarPicker.tsx`
- `supabase/migrations/20261216010000_admin_bottom_bar.sql`
- `e2e/choose-phone-bottom-bar.spec.ts`
Changes:
- `src/app/components/admin/PanelNav.tsx`
- `src/app/components/admin/AdminPanel.tsx`
- `src/app/components/admin/panel.module.css`
- `CLAUDE.md`
- `Reference.md`
Uses: `DEFAULT_BAR`, `checkBarChoice`, `usableBar`, `shownBar`, `useBottomBar`, `BAR_MESSAGES`, `BAR_PROBLEM_MESSAGES`, `groupedSections`, Bar icons, Bar problem wording, Owner-only admin route, First-use schema step. CLAUDE.md gains the route row, the content-storage sentence (table, stand-in key, not published, not tracked by Publish, not in global search, no saved versions) and nothing else.

### bottom-bar-falls-back-safely
Adds:
- `e2e/bottom-bar-falls-back-safely.spec.ts`
Changes:
- `src/lib/admin/bottomBar.ts`
- `src/app/components/admin/useBottomBar.ts`
- `src/app/components/admin/BottomBarPicker.tsx`
Uses: `useBottomBar` (its `failed` state, `retry` and stale-read guard), `usableBar`, `shownBar`, `DEFAULT_BAR`, `BAR_MESSAGES` (`notSaved`), the marker `adminBottomBarUnreachable`. It adds no reader, saver or route.
