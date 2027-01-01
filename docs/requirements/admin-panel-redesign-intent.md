# Intent: The admin panel is easy to read and consistent

- **Slug:** `admin-panel-redesign`
- **Owner:** Keith Lim, the site owner and the panel's only user
- **Status:** ready

## 1. Goal

Make the owner-only admin panel at `/bright-warm-greenhouse/` easy to read and calm to use, at a desk
and on a phone, as set out in the owner's approved proposal "Admin panel redesign" (kept in the
repository at `docs/requirements/admin-panel-redesign-proposal/index.html`). Every screen should have a
clear reading order. Boards and lists should show only their items, with adding and changing done in a
window on top. The same idea should look and read the same everywhere. What the panel does, stores
and publishes stays exactly as it is, and visitors to the public site see no change.

## 2. Business context

### 2.1 The problem today

The panel works, but it is hard to read. Every heading is body-sized and every button looks the same,
so Publish looks like Rename. Forms sit in the middle of boards and lists; on Subscriptions five of
them are always open, so the subscriptions themselves come last. Overdue work is grey text like
everything else. One error style is pink on white at about 2.1 : 1 contrast. The same action is called
Delete in one place and Remove in another, New in one and Add in another. The owner spends longer
finding things and is more likely to press the wrong control.

### 2.2 Why now, and what success looks like

The panel now holds tasks, notes, money and content, and the owner uses it daily, often on a phone.
Its clutter now costs more than its look. Success: each screen in the proposal matches its "Proposed"
capture. The owner can spot overdue and due-soon work at a glance on the Overview and the board. The
first subscription is on the first phone screen of Subscriptions, and no create or edit form sits
open on a board or list.

### 2.3 Users and their situation

The owner alone, signed in with Google, at a desk (around 1440 px wide) and on a phone (390 px, down to
375 px). Used several times a day, in both the light and the dark theme. Nobody else sees the panel,
and visitors to the public site are unaffected.

### 2.4 Business rules

- The panel stays owner-only, and what each screen saves, where and when is unchanged.
- Tapping or clicking outside a create or edit window never closes it. Close, Cancel or Escape with
  unsaved text asks before discarding it, as the editors do today.
- A failed save keeps the window open with everything typed, shows one error message in the shared
  error style, and lets Save be pressed again.
- The yearly spending chart opens on the current month, or else the latest month with figures. A month
  with nothing recorded says "Nothing recorded". Arrow keys move between months.
- On a phone only the Subscriptions toolbar scrolls sideways; the page itself never does, at any
  width down to 375 px.
- Words follow the proposal's wording table: Delete when a thing is gone for good, Remove only when the
  original stays; "Add <thing>", never "New"; "Save <thing>" on every form; sentences, empty states
  included, end with a full stop, and buttons, labels and headings don't.

### 2.5 What happens when it goes wrong

The worst outcomes are lost typed text, a control the owner can no longer reach, or a change that
leaks onto the public site or alters stored data. A screen that looks right but drops an action
(for example a form that can no longer be opened on a phone) is as bad as a crash. Tests that are
weakened to make a change pass would hide exactly these failures.

## 3. Non-goals

- No new feature, section, setting or data: only look, layout, interaction and wording change.
- No change to the public site, the blog, feeds or the sitemap.
- No change to the sign-in card, the panel's system font or the existing admin palette apart from the
  three status colours.
- No change to what the Assistant can do, beyond its one-line description.
- No full end-to-end suite run as a gate.

## 4. Pre-approved decisions

| Kind | What is approved | Why it is needed, and what it changes | Alternatives ruled out, and why | Cost or risk accepted |
| --- | --- | --- | --- | --- |
| New dependency | None | The icons (`lucide-react`) and charts (`recharts`) needed are already installed | — | — |
| New environment variable | None | — | — | — |
| External service or provider | None | — | — | — |
| Data store, sign-in or hosting change | None | — | — | — |
| Other choice the agent would otherwise guess | Existing end-to-end specs may be updated where they read words that the wording table changes, or fill in a form that now opens in a window: about 45 references across the specs | Without it the wording rules and the form window cannot be applied | Keeping today's mixed words was offered and declined | A changed test must still check the same behaviour; none may be deleted, skipped or loosened |

## 5. Hard constraints

- No public page, layout, feed or sitemap file changes, and the public pages render as before.
- No new table, migration, route, setting or dependency, and no change to what any admin route accepts or answers.
- No test is deleted, skipped or loosened; a test changes only to read the new words of the wording table or to open a form's window before filling it in.
- Every button and form that exists today is still reachable at 1440 px and 375 px, by mouse, touch and keyboard.
- Tapping or clicking outside a create or edit window never closes it or discards typed text.
- At 375 px wide no admin screen scrolls sideways; only the Subscriptions toolbar row does.
- Status labels and error text reach at least 4.5 : 1 contrast against their background in both themes.
- A status is never shown by colour alone: it always has its word and its icon.
- Styling uses the CSS tokens in `globals.css` (the three status colours added as tokens), with no raw colour values and no `dark:` variants.

## 6. Definition of done

- [ ] Overview, Tasks, Subscriptions, a list editor, Knowledge base and the phone screens look like the proposal's "Proposed" captures at 1440 px and 390 px, in light and dark.
- [ ] Each screen has one page title larger and heavier than body text, and Publish is the top bar's only ink-filled button.
- [ ] On the Overview, My tasks shows Overdue in red with an alert icon, Due this week in orange and In progress in green, each bold with a count pill.
- [ ] A task card's Overdue and Due today labels use the same colours, icons and weight as My tasks; Subscriptions' "Coming up soon" uses the warning colour.
- [ ] Adding or changing a task, column, tag, note, list entry, subscription, income, spending amount, repayment, card or subscription tag opens a window over the page with "Save <thing>" and Cancel; on a 390 px screen it opens as a bottom sheet.
- [ ] Clicking outside an open window with typed text leaves the window open and the text in place.
- [ ] The Subscriptions page shows its toolbar, monthly totals and subscriptions before any chart, with no form open on the page.
- [ ] Choosing a month on the yearly chart (click, tap or arrow key) shows that month's breakdown, total, income and left over; "Show all months" lists every month.
- [ ] On a 390 px screen the Subscriptions toolbar is one row that scrolls sideways, and the page width stays 390 px.
- [ ] Every error message uses one style whose text reaches 4.5 : 1 contrast in both themes.
- [ ] The words in the wording table read as proposed everywhere they appear.
- [ ] The Knowledge base area switch shows the chosen area as a segmented control with readable contrast, and usage counts sit in a quiet strip above it.
- [ ] `npm run build` passes, and each slice's own spec and the goal's acceptance spec pass.

## 7. Human-only items

- The owner's look at the result on SIT, at a desk and on a phone, in both themes: whether it matches the proposal is a judgement only the owner makes.

## 8. Notes for the agent (optional)

- The proposal (`docs/requirements/admin-panel-redesign-proposal/index.html`, with captures in `img/`) is the visual source of truth; its "Consistency" section holds the status, message, weight, modal and wording rules, and its "Build plan" a suggested five-phase order.
- `docs/requirements/admin-panel-redesign-proposal/prototype.patch` is the working prototype the captures were taken from, applied to this branch's code at the time. Use it as a reference only: re-derive each change through the pipeline with tests; do not apply it wholesale.
- The prototype's shared window wraps the existing task dialog shell (`TaskModal`) and turns into a bottom sheet under 640 px in `taskBoard.module.css`; reuse that shell rather than adding a dialog library.
- `e2e/` acceptance specs from earlier goals pin the system font and the sign-in colours; leave both alone.
- Inferred rather than said by the owner: the problem, why-now and people lines (§2.1–2.3) are drawn from the proposal's findings; the size of the work (about five slices) is the proposal's build plan.
