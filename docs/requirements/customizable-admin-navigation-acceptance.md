# Customizable admin navigation: intent acceptance

- **Intent:** `docs/requirements/customizable-admin-navigation-intent.md`

## Coverage

| Intent line | Outcome (one line) | Test id | Kind |
| --- | --- | --- | --- |
| §6.1 | Desktop side menu shows Site content and Personal with their sections in order | E2E-ACC-01 | automated |
| §6.2 | Phone Menu sheet shows the same two headings and sections | E2E-ACC-02 | automated |
| §6.3 | With no saved choice the bar is Overview, Profile, Posts, Images, Menu | E2E-ACC-03 | automated |
| §6.4 | Owner picks sections and order, saves, bar shows them then Menu | E2E-ACC-04 | automated |
| §6.5 | Saved choice shows after reload and in another browser | E2E-ACC-05 | automated |
| §6.6 | Zero or more than four sections cannot be saved | E2E-ACC-06 | automated (negative) |
| §6.7 | Unreadable choice shows default; failed save says so and bar unchanged | E2E-ACC-07 | automated |
| §6.8 | Route refused without sign-in; public pages unchanged | E2E-ACC-08 | automated (negative) |
| §6.9 | Side menu counts and current-section highlight remain after regrouping | E2E-ACC-09 | automated |
| §5.1 | Only the signed-in owner reads or changes the bar choice | E2E-ACC-10 | automated (negative) |
| §5.2 | Public site unchanged; nothing published or tracked by Publish | E2E-ACC-11 | automated (negative) |
| §5.3 | Every section reachable from side menu and Menu sheet whatever is on the bar | E2E-ACC-12 | automated |
| §5.4 | Counts and highlight kept in side menu and Menu sheet | E2E-ACC-09, E2E-ACC-13 | automated |
| §5.5 | Bar has 1 to 4 sections, Menu always last | E2E-ACC-14 | automated (negative) |
| §5.6 | Unreadable choice shows default; failed save changes nothing and says so | E2E-ACC-15, E2E-ACC-16 | automated (negative) |
| §5.7 | No new dependency, setting or outside service | E2E-ACC-17 | automated (negative) |
| §7 | Check the layout on the owner's real phone and desktop after the merge to `develop` (SIT) | — | manual: needs the owner's real devices and the deployed SIT site |
| §6 (visual) | Headings and bar look right at a glance (judgement of look) | — | manual: visual judgement no automated check can make |

## Test fixes

None.

## Test corrections

- E2E-ACC-08: in a combined run, earlier specs leave kept public pages mid-revalidation (stale-while-revalidate), so the first request served the old copy and triggered a refresh, making the "before" and "after" HTML differ. The test now requests each public page until two consecutive responses match before taking the "before" copy. The refusal assertions (401 for GET and PUT) and the before/after comparison are unchanged.

## Open findings

None.
