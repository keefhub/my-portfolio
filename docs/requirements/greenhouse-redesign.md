# The public site is redesigned mobile-first in the golden-pothos look: decomposition

- **Intent:** `docs/requirements/greenhouse-redesign-intent.md`
- **Date:** 2026-12-01

## Restatement

The landing page and blog are restyled, with no change to content, storage or the admin panel, so they read fully on a 360-430px phone and follow the approved golden-pothos proposal (palette, Fraunces/Geist/Geist Mono, tilted polaroid, timeline, growing cards), checked against intent §1.

## Impact analysis

### Touched modules

| Path | read / write | Why |
| --- | --- | --- |
| `src/app/globals.css` | write | New palette, renamed tokens (`--accent-blue*`, `--accent-rose*`, glow shadows), admin-scoped tokens that keep today's values, remove duplicate skip-link and focus blocks |
| `src/app/layout.tsx` | write | Load Fraunces beside Geist and Geist Mono (build-time Google font); theme script stays before paint |
| `src/app/components/header.tsx`, `footer.tsx`, `ThemeProvider.tsx` | write | Mobile nav, 44px targets, new tokens; the `ThemeProvider.tsx:25` lint error is left alone |
| `src/app/components/hero.tsx`, `aboutme.tsx` | write | Hero with name left and polaroid right, no polaroid without a photo, caption is the name only |
| `src/app/components/experienceTimeLine.tsx` | write | Flip cards become a left-rail timeline with in-place details |
| `src/app/components/project.tsx` | write | Fixed flip cards become cards that grow with content |
| `src/app/components/certifications.tsx`, `techstack.tsx` | write | Links always visible; tech stack on the new tokens |
| `src/app/components/blog/*`, `src/app/blog/**` | write | Featured post plus rows, serif titles, code and tables scroll in their own box |
| `src/app/not-found.tsx` | write | Uses renamed tokens |
| `src/app/components/admin/{AdminPanel,formParts,ImageLibrary}.tsx`, `PostPreview.tsx` | write (token names only) | Keep today's look via admin-scoped tokens; preview of a post reuses blog components |
| `CLAUDE.md`, `Reference.md` | write | Token catalog and conventions after the rename (§4) |
| `e2e/*.spec.ts` that name `--accent-*` | write | Follow the rename only |
| `src/app/page.tsx`, `src/lib/server/*` | read | Data flow and kept-read invariant stay unchanged |

### New surface

No storage keys, columns, endpoints or screens. New: the Fraunces font variable in `layout.tsx`, new CSS tokens, an admin-scoped token block, and one e2e spec per slice. The data each section receives is unchanged; `featured` already exists on posts (`src/lib/blog/types.ts`).

### Migration risk

None for stored data. The risk is visual: the admin panel shares the global tokens today, so the rename must not change its look (intent §5).

### What already covers part of this

Light/dark tokens and the pre-paint theme script already exist, and the admin's `PostPreview` shares blog rendering. No built feature covers the layout, palette or polaroid work.

## Slices

| Slug | Title | User goal | Intent lines served | Scenarios (est.) | Depends on | Needs (intent §4) |
| --- | --- | --- | --- | --- | --- | --- |
| `golden-pothos-site-frame` | Golden-pothos palette, fonts and page frame | A visitor sees the calm palette, serif headings and a phone-friendly header and footer in both themes | §1; §5 admin unchanged, no sideways scroll, 4.5:1 contrast, no theme flash, tokens only; §6 fonts, palette, contrast, theme, admin unchanged, build | 8 | none | Fraunces font, token rename (both approved) |
| `hero-polaroid-and-about` | Hero with tilted polaroid, and About | A visitor sees the owner's name and a tilted square polaroid, or no polaroid without a photo | §1; §5 polaroid, no sideways scroll; §6 polaroid, no polaroid, hero layout | 6 | `golden-pothos-site-frame` | None |
| `experience-rail-timeline` | Experience as a timeline | A visitor reads every Experience entry in full on a phone | §1; §5 full text by tapping, no clipping; §6 Experience full text and timeline | 6 | `golden-pothos-site-frame` | None |
| `project-cards-that-grow` | Projects as cards that grow | A visitor reads every project's full description and links | §1; §5 full text, no clipping; §6 projects full text and cards | 5 | `golden-pothos-site-frame` | None |
| `certifications-and-tech-stack-readable` | Certification links and tech stack on the phone | A visitor sees every certification link without hover, and every tech item | §1; §5 every link shown; §6 certification links | 5 | `golden-pothos-site-frame` | None |
| `blog-featured-and-readable-posts` | Blog list with a featured post, and readable posts | A visitor sees a featured post then rows, and reads posts whose code and tables scroll in their own box | §1; §5 no sideways scroll, no clipping; §6 no sideways scroll on blog, blog list, code and tables | 7 | `golden-pothos-site-frame` | None |

## Run order

Dependency order, earliest first. Status is one of `pending`, `written`, `BLOCKED: <what it needs>`.

| # | Slug | Why here | Status |
| --- | --- | --- | --- |
| 30 | `golden-pothos-site-frame` | First: carries the tokens, rename, fonts, admin-scoped tokens and doc amendments that every later slice builds on | written |
| 31 | `hero-polaroid-and-about` | Top of the page, the most visible change; needs only the new tokens | pending |
| 32 | `experience-rail-timeline` | Replaces the first fixed-size flip cards; needs only the new tokens | pending |
| 33 | `project-cards-that-grow` | Same hazard as Experience, separate section | pending |
| 34 | `certifications-and-tech-stack-readable` | Last landing sections; small | pending |
| 35 | `blog-featured-and-readable-posts` | Separate route family; also checks the admin preview still renders posts | pending |

## Coverage of the intent

| Intent line (§5 constraint or §6 definition of done) | Slice(s) |
| --- | --- |
| §5 No sideways scroll 360-430px | all six, each for its own sections; `blog-featured-and-readable-posts` for blog pages |
| §5 Every entry, link and post still shown, reachable by tapping | `experience-rail-timeline`, `project-cards-that-grow`, `certifications-and-tech-stack-readable`, `blog-featured-and-readable-posts` |
| §5 No clipping by fixed-height boxes | `experience-rail-timeline`, `project-cards-that-grow`, `hero-polaroid-and-about` |
| §5 AA contrast, light and dark | `golden-pothos-site-frame` (palette), re-checked by every slice for its own text |
| §5 Admin panel looks and behaves as today | `golden-pothos-site-frame` (admin-scoped tokens); the others touch no admin file |
| §5 Public pages remain static kept copies | all (no data-path file changes), proven at build in `golden-pothos-site-frame` |
| §5 Invariants and tokens only, no `dark:` | all |
| §5 Dark mode before first paint | `golden-pothos-site-frame` |
| §5 Polaroid square, name only, none without a photo | `hero-polaroid-and-about` |
| §5 Nothing pushed to protected branches | `/agentic-run` (one pull request into `develop`) |
| §6 No sideways scroll on landing, list, post | all six (landing: first five; blog: sixth) |
| §6 Experience and project full text without hover | `experience-rail-timeline`, `project-cards-that-grow` |
| §6 Certification links visible | `certifications-and-tech-stack-readable` |
| §6 4.5:1 contrast | `golden-pothos-site-frame` and each slice |
| §6 Fonts Fraunces / Geist / Geist Mono | `golden-pothos-site-frame` (applied by each slice to its own elements) |
| §6 Palette matches proposal | `golden-pothos-site-frame` |
| §6 Polaroid -3 degrees, square, caption | `hero-polaroid-and-about` |
| §6 No photo, no polaroid | `hero-polaroid-and-about` |
| §6 Timeline, growing cards, desktop hero | `experience-rail-timeline`, `project-cards-that-grow`, `hero-polaroid-and-about` |
| §6 Blog featured plus rows, scrolling code and tables | `blog-featured-and-readable-posts` |
| §6 Theme switch works, no light flash | `golden-pothos-site-frame` |
| §6 Admin looks the same | `golden-pothos-site-frame` |
| §6 `npm run build` passes, pages static | `golden-pothos-site-frame` and every slice at its gate |

## Decisions

1. [human: intent §4] Fraunces for headings, owner's name and post titles, loaded through `next/font/google` like Geist. Why: pre-approved.
2. [human: intent §4] Rename `--accent-blue*` and `--accent-rose*` and related variants to neutral names. Why: pre-approved; the rename and the `CLAUDE.md`/`Reference.md` update are done in the first slice so no later slice sees two vocabularies.
3. [human: intent §8] Admin keeps its look through its own scoped token block holding today's values, not through restyling. Why: the intent names this as the way.
4. [auto] The palette, token and font foundation is slice 1 together with header, footer and theme, not a layer-only slice. Why: the whole site visibly changes colour and type, and it can be checked in the app.
5. [auto] Hero and About are one slice. Why: they share the first screen and the polaroid caption rule; splitting gives no separately demonstrable change.
6. [auto] Certifications and tech stack are one slice. Why: both are small, list-shaped and need only token and tap-target changes.
7. [auto] Blog list, post page and code/table scrolling are one slice. Why: one route family and one e2e spec; the featured row needs no new data since `featured` exists.
8. [auto] Slices 2-6 are independent of each other and depend only on slice 1. Why: each owns different files, so any order works; the order shown is by visibility.
9. [auto] Only the feature's own e2e spec runs per slice, and the final acceptance is `/agentic-accept`. Why: matches the pipeline rules.
10. [human: intent §3] The polaroid caption is the owner's name only; the "Software engineer · Singapore" line and the "Singapore" caption in the proposal are dropped.
11. [auto] 44px minimum targets and `@media (hover:hover)` for hover-only effects are acceptance rules inside every slice's stories. Why: intent §8 asks for them site-wide.
12. [auto] No new dependency, environment variable, or data change is needed by any slice. Why: all work is CSS, markup and one font within §4.

## Human-only

- Look at the SIT site on a real phone and judge whether it matches the proposal and feels right.
- Merge the pull request into `develop`, and later promote it to `master`.
- Publish a square-friendly profile photo in the panel if the current one crops badly to 1:1.

## Rejected splits

- A "tokens only" foundation slice with no visible layout change: dropped, it is merged with the header, footer and theme so it is demonstrable (Decision 4).
- One slice per component for header, footer, and theme toggle: dropped, each is too small to demonstrate alone.
- Light mode and dark mode as separate slices: dropped, every section must be correct in both at once.
- One slice per landing section including About and Hero separately: dropped, see Decisions 5 and 6.

## Open findings

None.
