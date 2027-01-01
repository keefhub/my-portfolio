# Components

Fourteen parts. Each has a contract: what it must do, whatever the stack. In an existing repo, a component that meets its contract is left alone. In a new repo, the `templates/` file is the starting point.

---

## 1. Button: four kinds

| Kind | Look | Use |
| --- | --- | --- |
| `primary` | ink fill (`--foreground`), page-colour text, weight 600 | the one main action of a form or area: each form's Save, Publish, Send, a page's one create button. At most one per form or area, and one in the top bar |
| `secondary` | field fill (`--surface-alt`), strong border, weight 500 | Cancel, toolbar buttons |
| `quiet` | no fill or border, muted 13–14 px text | column actions (Rename, Delete), Sign out, rarely used controls |
| `addRow` | dashed border, full width, drawn plus icon | "Add task" at the end of a lane or list |

Contract:
- All kinds 44 px tall at least; quiet buttons 44 × 44 at least.
- Hover, press and focus from the interaction layer (tokens.md). Disabled stops both.
- Icons are drawn (SVG, `aria-hidden="true"`), never typed characters such as `+`, `→` or `×`, which would join the button's accessible name.
- Expose the kind as `data-variant` so tests and styles can find it.
- Destructive actions do not get a red fill. Delete is a quiet or secondary button that opens a confirm; the confirm's button says "Delete <thing>".

## 2. StatusLabel

An icon, a word and a colour together, in weight 700, with an optional count pill.

| Kind | Tone | Icon (Lucide name) |
| --- | --- | --- |
| failed | danger | `TriangleAlert` |
| overdue | danger | `TriangleAlert` |
| due-today | warning | `Clock` |
| due-this-week / coming up | warning | `CalendarClock` |
| in-progress / active | success | `CircleDot` |

Contract:
- Never colour alone: the word is always visible text, the icon is `aria-hidden`.
- One lookup table maps kind → tone and icon. Every screen uses it, so Overdue on a card and Overdue in a summary look identical.
- The words come from the caller, so the component never hard-codes copy.
- `role="alert"` only for a status that appears after an action failed; otherwise no live role.
- Wraps on narrow screens instead of overflowing (`overflow-wrap: anywhere`).

Priority uses the same tones as dots: Urgent danger, High warning, Medium marker (accent), Low muted. A priority dot always sits beside its word.

## 3. CountPill

A count in a pill of the same colour as its label: `1px solid currentColor`, transparent fill, weight 700, `min-width: 1.5em`, centred, tabular numbers. Used beside status labels and lane names (points, item counts).

## 4. ErrorMessage and Notice

- **ErrorMessage:** one style for every failure in the product. `--status-danger` text at weight 600, on an 8% danger tint over the surface, with a 3 px danger bar on the left, radius `--radius-md`. `role="alert"`. Text from the caller, in the form "<The thing> could not be <done>. Try again." (wording.md).
- **Notice:** quiet status and help lines are muted text with no box (`role="status"`). A success confirmation ("Saved.") stays quiet: a failure is loud, a success is not.
- There is exactly one ErrorMessage component. In an existing repo with several error styles, keep the one that is closest, bring it up to contract, and point the others at it.

## 5. Field

Label above the input, help below, error below that.

- Label 15 px weight 500, tied to the input (`<label for>` or wrapping).
- Input 16 px, 44 px tall, `--surface-alt` fill, `--border-strong` border, `--radius-md`.
- An invalid field gets `aria-invalid="true"` and `aria-describedby` pointing at its error text; the error is an ErrorMessage or a short danger line under the field.
- A required mark is a word ("Required"), not a red asterisk alone.

## 6. Chip

A small rounded label for facts on a card: a due date, a priority (dot + word), a tag (tag colour + name). 13 px, weight 400 (500 for tag names), radius 999 px, a 1 px border or a tag-colour fill. Chips are not buttons unless they do something; a chip that filters is a toggle button with `aria-pressed`.

## 7. Card

`--surface` fill, 1 px `--border-strong`, 14 px radius, no shadow at rest, `--shadow-md` on hover if it is clickable. Inside: title (weight 400 for items in a list, 600 for a section card), then status labels first, then chips, then meta lines (one size, muted). No boxes inside boxes.

## 8. EmptyState

A dashed panel (`1px dashed --border`, radius 14 px, muted text, centred) with one sentence ending in a full stop ("No notes yet.") and, when it helps, the one button that adds the first item. Never a stray line of text.

## 9. PageHeader, TopBar, SideMenu, BottomBar

- **PageHeader:** the screen's one `h2` page title, optional one-line description in muted text, and the page's create button (primary) on the right on a desktop, under the title on a phone.
- **TopBar:** 64 px, sticky, frosted. Holds the product name, global search if any, and the one primary action for the whole app (for example Publish) with its status written beside it, not under it. On a phone the primary action sits on its own row, inside 375 px.
- **SideMenu:** sections with a drawn icon each, grouped under small headings, the current section marked with `aria-current="page"` and the accent marker.
- **BottomBar (phone):** up to 4 sections plus Menu, icon and word each, 44 px targets, chosen one marked.

## 10. SegmentedControl

For switching between two to four areas of one screen (Notes / Ask / Study). A row of toggle buttons in a tinted track; the chosen one is lifted on `--surface` with ink text and weight 600, the rest muted. `role="tablist"` / `role="tab"` with `aria-selected`, or toggle buttons with `aria-pressed`; arrow keys move between them. Never white text on a light accent.

## 11. Dialog shell and FormWindow

- **Dialog shell:** a centred window over a scrim, rendered in a portal on the body. Focus moves in on open, is trapped inside, and returns to the opener on close. A press on the scrim must not pull focus out of the window (prevent the scrim's mousedown default), or Escape and Tab stop working after a stray press. The body does not scroll behind it. Below 640 px it becomes a bottom sheet, 92 dvh at most, with the footer pinned above the screen edge (safe area).
- **FormWindow:** the shell plus a header (title naming the action and its target: "Add task to To do", "Edit Netflix"), a Close button (`aria-label="Close"`, drawn ×), a scrolling body, and a footer with the primary "Save <thing>" (which submits the form by `form=` id) and secondary "Cancel".
- Behaviour is in ux-flows.md: scrim never closes a form, Close / Cancel / Escape ask first when anything changed, a failed save keeps the window open, nothing can leave while a save is in flight.
- One FormWindow for the whole product. Every create and edit form uses it. A one-record settings page (a profile) may stay a page, because the page is the form.

## 12. ConfirmDialog

For a delete, or for leaving a form with unsaved changes. Small window: one sentence saying what will happen ("Delete Netflix? This cannot be undone."), a secondary "Cancel" (focused first) and the action button ("Delete subscription", "Leave without saving"). Scrim and Escape cancel; they never confirm.

## 13. Board, Lane, AddRow, ListEditor, Toolbar

- **Board:** lanes side by side on a desktop, stacked on a phone. Each **Lane** is a tinted column (`--background-alt` or a faint accent tint) whose header has the name and a CountPill (points or items) on one line, with quiet column actions (Rename, Delete, Mark as done). Cards inside; on a phone a long lane scrolls inside itself. The lane ends with an **AddRow** that opens the FormWindow.
- **ListEditor:** the list stays on screen; Add opens the FormWindow empty, a row's Edit opens it filled. Reorder, delete and the empty state live on the list. The list never swaps itself out for a form.
- **Toolbar:** one row of buttons for a page (the create button as primary, the rest secondary). On a phone the row scrolls sideways (`overflow-x: auto`, edge-to-edge, a fade at the right edge to show there is more), and the page itself never scrolls sideways.

## 14. Chart with breakdown

When a chart has a point per period (months, weeks), each point is a button. Click, tap or arrow keys choose one; its breakdown (each source, the total, the target or income, what is left over) opens beside the chart on a desktop and under it on a phone, and the other points fade. It opens on the current period, or else the latest period with figures. A period with nothing recorded says "Nothing recorded." A "Show all <periods>" toggle lists every period as text, so screen readers and tests can read every figure. One currency or unit per chart; never add or convert units silently.
