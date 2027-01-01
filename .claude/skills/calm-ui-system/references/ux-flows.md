# Flows

The behaviour that makes the components feel safe. These are not optional styling; each one prevents lost work or a wrong press.

## Reading order of every screen

1. Page title (the one `h2`).
2. What needs attention now: status labels (overdue, failed, due soon) with counts.
3. The items themselves (the list, the board, the subscriptions).
4. Charts and summaries.
5. Settings and rarely used controls, as quiet buttons or behind a window.

A summary card (for example "My tasks" on a home screen) groups items under status labels in a fixed order (danger, then warning, then success), shows the first few titles of each with a count pill, and links to the full section. A count that could not be read says so ("Your tasks could not be loaded.") and never shows zero.

## Create and edit

1. The person presses a create button ("Add task") or an item's Edit.
2. The FormWindow opens over the page; the page stays put underneath, dimmed. Nothing on the page moves.
3. Focus goes to the first field (create) or the window (edit). Tab stays inside.
4. Save "Save <thing>" submits. While the save is in flight, Save, Close and Cancel are disabled and Escape does nothing, so the person cannot leave halfway through a save.
5. **Success:** the window closes, focus returns to the button that opened it, the list shows the change, and an optional quiet "Saved." notice appears.
6. **Failure:** the window stays open with everything typed, one ErrorMessage appears at the top of the body ("The task could not be saved. Try again."), focus moves to it or stays on Save, and Save can be pressed again. Field errors appear under their fields and the first invalid field gets focus.

## Unsaved changes

- The window compares the fields with their values when it opened. "Dirty" means any field differs.
- A press on the scrim never closes a form window, dirty or not.
- Close, Cancel and Escape on a clean window close it at once.
- Close, Cancel and Escape on a dirty window open a ConfirmDialog: "Leave without saving?" with "Keep editing" (focused) and "Leave without saving".
- Leaving the screen (menu, back button, browser close) while a window is dirty asks the same question (a leave guard, plus `beforeunload` for the browser).
- Escape pressed inside a nested control that uses Escape itself (an open dropdown, a date picker, a rich-text link box) is handled by that control only and never also closes the window.

## Delete

1. Delete is a quiet or secondary button on the item or in its window.
2. It opens a ConfirmDialog naming the item and the consequence ("Delete Netflix? This cannot be undone." or "Delete the column To do and its 3 tasks?").
3. Cancel is focused first. The confirm button names the action ("Delete subscription").
4. On success the item disappears and focus moves to a sensible neighbour (the next item, or the list's add button). On failure an ErrorMessage says "<The thing> could not be deleted. Try again." and nothing is removed from the screen.

Use **Remove** instead of Delete only when the original stays (unlinking a note from a task, taking a paragraph out of an unsaved form). Remove needs no confirm when it can be undone by adding it back.

## Statuses and dates

- Work out "today" in one place, in the person's own time zone (or the product's chosen one), and pass it in. Never compute a day in two places.
- A finished item shows no overdue or due label.
- Overdue: due date before today and not finished. Due today: due date is today. Due this week: today through the sixth day after today.
- Format dates in a fixed time zone on the server and the client alike, so server-rendered and client-rendered text agree.

## Phone (375–390 px)

- Every window is a bottom sheet with Save and Cancel pinned above the screen edge.
- The page never scrolls sideways at 375 px. Long words and titles wrap (`overflow-wrap: anywhere`, `min-width: 0` on flex children).
- Only a toolbar row may scroll sideways; it runs to the screen edges and fades at the right.
- The top bar's primary action has its own row; its status sits beside it.
- A bottom bar holds up to four sections plus Menu.
- Lanes stack and each long lane scrolls inside itself.
- Inputs are 16 px so the phone does not zoom on focus.

## Loading and empty

- First load: a quiet "Loading…" line or skeleton in the area's place, never a blank screen. A load that fails shows an ErrorMessage with "Try again" where the content would be, and leaves the rest of the screen usable.
- Empty: the dashed EmptyState with its sentence and, when helpful, the one button that adds the first item.

## Keyboard

- Tab order follows the reading order. Every control is reachable; focus is always visible.
- Enter submits a form from a single-line field. Escape follows the unsaved-changes rules.
- Arrow keys move within a SegmentedControl, a chart's periods and a list being reordered.
- `/` may focus global search, except while typing in a field.
