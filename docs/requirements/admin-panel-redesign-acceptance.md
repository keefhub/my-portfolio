# Admin panel redesign: intent acceptance

- **Intent:** `docs/requirements/admin-panel-redesign-intent.md`
- **Spec:** `e2e/admin-panel-redesign-acceptance.spec.ts` (22 test ids, 23 runs because E2E-ACC-11 runs at 390 and 375 px)

## Coverage

| Intent line | Outcome (one line) | Test id | Kind |
| --- | --- | --- | --- |
| §6.1 | The screens look like the proposal's "Proposed" captures at 1440 and 390 px, light and dark | — | manual: matching a capture is a visual judgement; the measurable parts (titles, colours, order, windows, switch, widths) are asserted by E2E-ACC-01 to 14 and the owner's own look is §7 |
| §6.2 | Each screen has one page title larger and heavier than body text; Publish is the top bar's only ink-filled button (five screens, both themes) | E2E-ACC-01 | automated |
| §6.3 | My tasks: Overdue red with alert icon, Due this week orange, In progress green, each bold with a count pill | E2E-ACC-02 | automated |
| §6.4 | Task card Overdue and Due today share My tasks' colour, weight and icon; Coming up soon uses the warning colour and only within 7 days | E2E-ACC-03, E2E-ACC-04 | automated |
| §6.5 | Adding or changing a task, column, tag, note, list entry, subscription, income, amount, repayment, card and subscription tag opens a window with "Save <thing>" and Cancel, no form left on the page; a bottom sheet at 390 px | E2E-ACC-05, E2E-ACC-06 | automated |
| §6.6 | Clicking or tapping outside an open window with typed text leaves it and the text in place | E2E-ACC-07 | automated |
| §6.7 | Subscriptions shows toolbar, totals and subscriptions before any chart with no form open; first subscription is on the first 390 px screen | E2E-ACC-09 | automated |
| §6.8 | Yearly chart: month by click, arrow key or bar shows breakdown, total, income, left over; "Nothing recorded"; "Show all months" lists all twelve | E2E-ACC-10 | automated |
| §6.9 | At 390 and 375 px the Subscriptions toolbar is one row that scrolls sideways and the page stays at screen width | E2E-ACC-11 | automated |
| §6.10 | A failed save keeps the window and text, shows one error style (same in two screens), 4.5 : 1 in both themes | E2E-ACC-12 | automated |
| §6.11 | Delete / Remove, Add <thing>, Save <thing>, no "New", and full stops on empty states and the Assistant line read as the wording table says | E2E-ACC-13 | automated |
| §6.12 | Knowledge base switch is a segmented control with 4.5 : 1 contrast in both themes at 1280 and 375 px; usage counts sit in a quiet strip above it | E2E-ACC-14 | automated |
| §6.13 | `npm run build` passes and each slice's spec and this spec pass | — | manual: a build and the slice specs are the pipeline's own gate runs, not something a test of the running app can observe; this spec's own pass is its run result |
| §5.1 | No public file differs from before the goal, public pages and feeds render with no panel marker or status token | E2E-ACC-15 | automated (negative) |
| §5.2 | No change under api, server, supabase, package files or workflows and no new route or SQL file; admin routes still refuse a signed-out person and a stranger and still answer 400 to bad bodies | E2E-ACC-16 | automated (negative) |
| §5.3 | No spec lost a test or was deleted; no spec skips, fixmes or onlys a test | E2E-ACC-17 | automated (negative; "loosened" is judged by the feature review, only deletion, skipping and test count are machine-checked) |
| §5.4 | Every create button works by keyboard at 1440 px (focus enters the window, Escape closes it) and by touch at 375 px; Publish, Menu and Sign out stay in reach | E2E-ACC-19 | automated |
| §5.5 | Presses on the scrim, corners, edges and double press never close the window or drop text; Escape and Cancel still ask first and Stay keeps the text | E2E-ACC-08 (and E2E-ACC-07) | automated (negative) |
| §5.6 | At 375 px no section scrolls sideways, with or without a window open, and no row other than the Subscriptions toolbar scrolls | E2E-ACC-20 | automated (negative) |
| §5.7 | Status labels (My tasks, card, Coming up soon) and error text reach 4.5 : 1 in both themes | E2E-ACC-21 (and E2E-ACC-12, E2E-ACC-14) | automated |
| §5.8 | With colour removed each status still shows its word and its own icon | E2E-ACC-22 | automated (negative) |
| §5.9 | Lines added by the goal contain no raw colour value and no `dark:`; the three status tokens are declared in both themes | E2E-ACC-18 | automated (negative) |
| §7 | The owner's look at SIT, at a desk and on a phone, in both themes | — | manual: whether it matches the proposal is the owner's judgement |

## Test fixes
None.

## Open findings
None.
