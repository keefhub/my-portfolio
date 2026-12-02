# The public site is redesigned mobile-first in the golden-pothos look: intent acceptance

- **Intent:** `docs/requirements/greenhouse-redesign-intent.md`
- **Spec:** `e2e/greenhouse-redesign-acceptance.spec.ts`

Intent lines are numbered in the order they appear: §5.1 to §5.10 for the hard constraints, §6.1 to §6.13 for the definition of done, §7.1 to §7.3 for the human-only items.

## Coverage

| Intent line | Outcome (one line) | Test id | Kind |
| --- | --- | --- | --- |
| §6.1 | At 360, 390 and 430 px the landing page, blog list and a blog post do not scroll sideways | E2E-ACC-01 | automated |
| §6.2 | Every Experience entry's description and details, and every project's description, tags and links, are readable by tapping on a phone | E2E-ACC-02 | automated |
| §6.3 | Every certification that has a link shows it without hover; a tap opens it | E2E-ACC-05 | automated |
| §6.4 | Landing and blog text measures at least 4.5:1 in light mode | E2E-ACC-06 | automated |
| §6.4 | Landing and blog text measures at least 4.5:1 in dark mode | E2E-ACC-06 | automated |
| §6.4 | The contrast scan itself fails a pale link on a pale page | E2E-ACC-07 | automated (negative control) |
| §6.5 | Headings Fraunces, body Geist, dates, tags, years and code Geist Mono | E2E-ACC-08 | automated |
| §6.6 | The light and dark pages wear the golden-pothos palette | E2E-ACC-09 | automated |
| §6.7 | The photo is a polaroid tilted about -3 degrees, square, captioned with the name, on phone and desktop | E2E-ACC-10 | automated |
| §6.8 | With no photo published, no polaroid, caption or image appears | E2E-ACC-12 | automated |
| §6.9 | Hero has the name left and polaroid right on a laptop, polaroid below the buttons on a phone | E2E-ACC-13 | automated |
| §6.9 | Experience is a left-rail timeline whose details open in place | E2E-ACC-14 | automated |
| §6.9 | Project cards grow with their content and hold it | E2E-ACC-15 | automated |
| §6.10 | The blog list shows one featured post then rows; no featured post means rows only | E2E-ACC-16 | automated |
| §6.10 | Code blocks and tables scroll inside their own box on a phone | E2E-ACC-18 | automated |
| §6.11 | Loading in dark mode shows no light flash; the switch works and sticks | E2E-ACC-19 | automated |
| §6.11 | A saved light choice on a dark-preferring device shows light from first paint; blocked storage does not break the page | E2E-ACC-20 | automated |
| §6.11 | The theme switch is a 44 px target and works by tap | E2E-ACC-21 | automated |
| §6.12 | The admin panel keeps its look in light and dark mode, signed out and signed in | E2E-ACC-22 | automated |
| §6.13 | The public pages are prerendered kept copies in the built output and the panel is dynamic | E2E-ACC-24 | automated |
| §6.13 | Publish still renews the redesigned pages; an unpublished edit does not reach visitors | E2E-ACC-25 | automated |
| §6.13 | `npm run build` passes | — | manual: the test run serves a build it did not make, so a green build is read from the build gate, not from a test (E2E-ACC-24 only proves the built output is the static kind) |
| §5.1 | No sideways scroll at 360 to 430 px, with long words and all details open, and the measure sees a deliberately wide page | E2E-ACC-01 | automated (negative) |
| §5.1 | A wide code block or table does not widen the page | E2E-ACC-18 | automated (negative) |
| §5.2 | Every Experience entry, project, link, tag and detail is reachable by tapping, with no hover | E2E-ACC-02 | automated |
| §5.2 | Profile name, headline, About paragraphs and social links are shown | E2E-ACC-03 | automated |
| §5.2 | Every certification, tech category and tool is shown; a link-less certification shows no link | E2E-ACC-05 | automated |
| §5.2 | Every published post opens from the list; a draft is not listed and has no page | E2E-ACC-16, E2E-ACC-17 | automated (negative for the draft) |
| §5.3 | No text is cut off by a fixed-height box, a line clamp or an ellipsis, and the scan reports a box that does | E2E-ACC-04 | automated (negative) |
| §5.4 | All text, links and button labels reach 4.5:1 in both themes, and the scan fails a pale link | E2E-ACC-06, E2E-ACC-07 | automated (negative) |
| §5.5 | The admin panel keeps its colours and font, and takes none of the public palette | E2E-ACC-22 | automated (negative) |
| §5.5 | Panel access is unchanged: signed-out and stranger see nothing, the owner gets the panel, the admin API refuses an anonymous call | E2E-ACC-23 | automated (negative) |
| §5.6 | Public pages stay kept copies: no cookie read, no `set-cookie`, same body with or without a session, `revalidate = false` | E2E-ACC-24 | automated (negative) |
| §5.6 | Only Publish renews the pages | E2E-ACC-25 | automated (negative) |
| §5.7 | No raw colour, no `dark:` variant and no old colour name in public files; the pattern catches a sample | E2E-ACC-26 | automated (negative) |
| §5.7 | The six invariants: no `output`, no cookie or sign-in call in public files, trailing slash in three places and an unslashed address redirects, no client blog barrel, one origin, unoptimized images, UTC dates in two time zones | E2E-ACC-27 | automated |
| §5.8 | Dark mode is applied before first paint, with no light flash, on three public pages | E2E-ACC-19 | automated (negative) |
| §5.8 | The opposite case: a saved light choice is never shown dark first | E2E-ACC-20 | automated (negative) |
| §5.9 | Polaroid is square, tilted, captioned with the name only and carries no "Singapore" | E2E-ACC-10 | automated |
| §5.9 | A non-square photo is cropped, not stretched | E2E-ACC-11 | automated |
| §5.9 | No photo means no polaroid, no figure, no image and no error | E2E-ACC-12 | automated (negative) |
| §5.10 | A push to `develop`, `main` or `master`, a force push, and a pull request to another base are refused; a feature push and a pull request into `develop` are allowed | E2E-ACC-28 | automated (negative) |
| §7.1 | Look at the SIT site on a real phone and judge whether it matches the proposal | — | manual: a human judgement of look and feel on a real device |
| §7.2 | Merge the pull request into `develop`, and later promote it to `master` | — | manual: only the owner merges |
| §7.3 | Publish a square-friendly profile photo if the current one crops badly | — | manual: depends on the owner's own photo and taste; E2E-ACC-11 only proves the crop is a crop |

## Test fixes

None.

## Open findings

None.

## Changes after merging develop (2026-12-02)

- E2E-ACC-22: the signed-in (owner) view no longer asserts the old card's border and shadow. Develop's `cms-panel-shell` replaced the owner card with a full-screen shell, so "the panel as it is today" no longer has them. The owner view still asserts the page and section backgrounds, the heading colour and font, the `--accent-primary` value and that no public-palette colour appears. The signed-out view keeps every check.
