---
name: calm-ui-system
description: Build or bring up to standard a calm, consistent app interface (admin panels, dashboards, internal tools, any signed-in product UI) from one fixed set of design rules, tokens, components, flows and words. In a NEW repository it creates every reusable component from scratch and wires the UX flows. In an EXISTING repository it first audits what is already there, then fills only the gaps, reusing and extending the repo's own components and palette, and never recreates or restyles what already meets the standard. Use when asked to set up a UI kit or design system, make an app's interface consistent, add the standard components to a project, or check a project's UI against these rules. Not for marketing or landing pages (use a visual design skill for those).
---

# Calm UI system

One set of rules for app interfaces that are easy to read and calm to use, at a desk and on a phone, in light and dark. It came out of a real admin-panel redesign, and every rule here was built and tested there.

The system has five parts. Read the reference file for a part before you build or audit it:

| Part | File | What it settles |
| --- | --- | --- |
| Design rules | this file, § The six rules | why every other choice is made |
| Tokens | [references/tokens.md](references/tokens.md) | colours (with three status colours), type scale, weights, radii, spacing, states |
| Components | [references/components.md](references/components.md) | the 14 reusable parts and what each must do |
| Flows | [references/ux-flows.md](references/ux-flows.md) | create and edit in a window, unsaved changes, failed save, delete, phone behaviour |
| Words | [references/wording.md](references/wording.md) | Add, Save, Delete vs Remove, full stops, error sentences |
| Audit | [references/audit-checklist.md](references/audit-checklist.md) | how to find gaps in an existing repo, and how to judge them |
| Starter code | [templates/](templates/) | React + TypeScript + CSS reference versions of the components, for a new repo |

## The six rules

1. **One thing leads.** Each screen has one page title, larger and heavier than body text. Each form or area has at most one ink-filled main action. Everything else steps down.
2. **The content comes first.** Show what the person came to see (their items, their tasks, their figures) first. Charts follow it. Settings and forms open on demand.
3. **Quiet controls, loud facts.** Rarely used controls (Rename, Delete, Mark as done) are text buttons. Figures (prices, totals, counts) and statuses get size, weight and colour.
4. **Every control answers.** Hover, press and keyboard focus are visible on every control.
5. **Change the look, not the product.** Routes, data, roles and behaviour stay. Touch targets are at least 44 px.
6. **Boards hold items; forms open on top.** Adding or changing anything opens a window over the page. A board, list or page shows only its items and the buttons that open those windows.

## Hard constraints (both modes)

- A status is never shown by colour alone: always an icon, a word and a colour together.
- Status text and error text reach at least 4.5 : 1 contrast against their background, in both themes.
- Tapping or clicking outside a create or edit window never closes it and never discards typed text.
- At 375 px wide no screen scrolls sideways. Only an explicit toolbar row may scroll sideways.
- Every button and form that existed before is still reachable at desktop and 375 px, by mouse, touch and keyboard.
- Styling goes through tokens (CSS custom properties or the repo's own token system). No raw colour values in components. Dark mode is a token override, not per-component dark variants.
- No new dependency unless the repo owner approves it. Icons come from whatever icon set the repo already uses (the reference uses `lucide-react`); a new repo may add one icon library.
- No test is deleted, skipped or loosened. A test changes only to read new words or to open a window before filling a form, and it still checks the same behaviour.

## Step 0: pick the mode

Look at the repository before anything else.

- **New mode:** there is no app UI yet, or the user says it is a new project. Follow § New repository.
- **Existing mode:** there is any app UI already (components, pages, a stylesheet with colours). Follow § Existing repository. When in doubt, use existing mode: it never rebuilds what works.

Also find out, from the repo itself:
- the framework (React, Vue, Svelte, plain HTML, native) and the styling method (CSS modules, Tailwind, CSS-in-JS, plain CSS);
- the test runner, if any, and whether there are end-to-end tests that read button names or headings;
- the repo's own rules file (CLAUDE.md, AGENTS.md, CONTRIBUTING.md). Its rules win over this skill where they conflict; say so in your report.

The templates are React + TypeScript + plain CSS. In another stack, keep each component's contract (components.md) and translate the code.

## New repository

Build the whole system once, in this order, so each layer uses the one before it:

1. **Tokens.** Add the light and dark token blocks, the type scale, weights and the interaction layer from [references/tokens.md](references/tokens.md) to the global stylesheet (`templates/tokens.css`). Add the inline theme script so the theme is set before paint.
2. **Primitives.** Button (four kinds), StatusLabel, CountPill, ErrorMessage and Notice, Field (label, input, help, error), Chip.
3. **Containers.** Card, EmptyState, PageHeader, TopBar with the one primary action, SideMenu and BottomBar for phones, SegmentedControl.
4. **The window.** FormWindow on a Dialog shell: a centred window on a desktop, a bottom sheet under 640 px, with the unsaved-changes guard and ConfirmDialog ([references/ux-flows.md](references/ux-flows.md)).
5. **Layouts.** Board with Lanes and an AddRow, ListEditor (list plus window), Toolbar row that scrolls sideways on a phone, and the chart-with-breakdown pattern if the product has charts.
6. **Words.** Put the wording helpers (`saveLabel`, `addLabel`, `CANCEL_LABEL`, error sentence builder) in one module and use them everywhere ([references/wording.md](references/wording.md)).
7. **One worked screen.** Build one real screen end to end with these parts (for example a list with add, edit and delete) to prove the flow, then use it as the pattern for the rest.
8. **Check.** Run § Verify.

Write one short `docs/ui-system.md` (or the repo's equivalent) that lists the components, where they live and the six rules, so later work reuses them instead of making new ones.

## Existing repository

The aim is to close gaps, not to redesign. Work in three passes and stop at the end of each to check scope.

### Pass 1: inventory (read only)

Follow [references/audit-checklist.md](references/audit-checklist.md). For each of the 14 components and each flow, record one of:

- **Meets:** the repo already has it and it meets the contract. Leave it alone; do not rename, move or restyle it.
- **Partial:** it exists but misses part of the contract (for example a dialog with no focus trap, a button with no focus ring, an error style below 4.5 : 1). Plan the smallest change that closes the gap, in the existing file.
- **Missing:** nothing in the repo does this job. Plan a new component, styled with the repo's own tokens and conventions.
- **Not needed:** the product has no use for it (no charts, no boards). Skip it.

Also map the repo's own tokens onto the system's roles (background, surface, ink, muted, border, accent). Keep the repo's palette and fonts. Add only what is missing, usually the three status colours and the type scale.

Write the inventory as a table in your reply (or in `docs/ui-audit.md` if the user wants a file) before changing anything: component, status, where it lives, the gap, the planned change.

### Pass 2: close the gaps, smallest first

Order: tokens and contrast fixes, then primitives (buttons, status, errors), then the window and its flows, then layouts, then words.

- Extend the existing component rather than adding a parallel one. Two Button components is a bug.
- Change a screen's layout only where it breaks a rule (a form open on a board, a status shown by colour alone, a page that scrolls sideways). A screen that already follows the rules stays as it is, even if it looks different from the templates.
- Keep accessible names that tests or users depend on, unless the wording rules change them. When they do, update the tests that read them in the same change.
- Never touch public or marketing pages, data, routes or behaviour as part of this work.

### Pass 3: report

List what met the standard already, what you changed and why (one line each, naming the rule), what you left alone on purpose, and anything you could not check (for example a contrast pair you could not measure, or a screen that needs a human look on a phone).

## Verify

Run whatever the repo has: typecheck, lint, build, and the tests for the screens you touched. Then check by hand or with a browser tool (Playwright, if installed):

- each changed screen at about 1440 px and at 375 px, in light and dark;
- no sideways scroll at 375 px (`document.documentElement.scrollWidth <= innerWidth`);
- every status pair and the error style at 4.5 : 1 or more (compute from the token values, or measure);
- keyboard: Tab reaches every control, focus is visible, a window keeps focus inside and returns it on close, Escape asks before discarding typed text;
- a press on the scrim of a form window with typed text leaves the window and the text in place;
- a failed save keeps the window open with the text and shows one error message.

Report each check as passed, failed (with what you saw) or not run (with why). Never claim a check you did not run.
