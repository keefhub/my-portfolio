# Audit checklist (existing repositories)

Read before you change anything. The output is an inventory table; nothing is edited in this pass.

## How to look

Use a search tool (or a search subagent) rather than reading every file. Useful searches, adapted to the stack:

| Looking for | Search for |
| --- | --- |
| Tokens and themes | `--background`, `--surface`, `:root`, `data-theme`, `prefers-color-scheme`, `dark:`, a `theme` file, Tailwind `@theme` or `theme.extend` |
| Raw colours in components | `#[0-9a-fA-F]{3,8}\b`, `rgb(`, `hsl(` outside the token file |
| Buttons | `<button`, `Button`, `variant=`, `btn` classes |
| Status and badges | `Badge`, `Status`, `Overdue`, `overdue`, `due`, `Pill`, `Tag` |
| Errors | `role="alert"`, `error`, `Error`, `text-red`, `color: red`, `danger` |
| Dialogs | `Dialog`, `Modal`, `role="dialog"`, `aria-modal`, `createPortal`, `<dialog` |
| Forms | `<form`, `onSubmit`, `Save`, `Submit`, `New `, `Create ` |
| Empty states | `No .* yet`, `empty`, `Empty` |
| Focus styles | `:focus-visible`, `outline: none`, `outline: 0` |
| Phone layout | `@media`, `max-width`, `overflow-x`, `100vw` |
| Words | `Delete`, `Remove`, `New `, `Add `, `"Save"`, `Submit` |
| Tests that read words | the e2e or component test folder for `getByRole(`, `getByText(`, `name:` with the words above |

Then look at the running app if you can (a dev server and a browser tool): each main screen at about 1440 px and 375 px, in both themes.

## What to record

For each line, mark **Meets**, **Partial** (name the gap), **Missing** or **Not needed**, with the file where it lives.

### Tokens
- [ ] Colours come from tokens; components hold no raw colour values.
- [ ] Dark mode is a token override, not per-component dark rules.
- [ ] Danger, warning and success colours exist and reach 4.5 : 1 on the surface in both themes.
- [ ] A type scale gives the page title more size and weight than body text; card titles sit between them.
- [ ] The weight ladder holds: bold is reserved for statuses, not scattered.
- [ ] Hover, press and visible focus on every control; no `outline: none` without a replacement.
- [ ] The theme is set before paint (no flash of the wrong theme).
- [ ] Colours do not fade on theme change.

### Components
- [ ] Button has distinct primary, secondary, quiet and add-row kinds; at most one primary per form or area.
- [ ] Every control is at least 44 px.
- [ ] Icons in buttons are drawn and hidden from the accessible name.
- [ ] One StatusLabel with icon + word + colour; the same status looks the same on every screen.
- [ ] One ErrorMessage style, 4.5 : 1 or more, `role="alert"`.
- [ ] Fields have tied labels, 16 px inputs, and errors linked with `aria-describedby`.
- [ ] Cards have no boxes inside boxes; statuses lead, meta lines follow.
- [ ] Empty states are a panel with a sentence, not a stray line.
- [ ] One page title per screen; one primary action in the top bar.
- [ ] Area switches have a readable chosen state (no white on a light accent).
- [ ] One dialog shell: focus in, trapped, returned; body scroll locked; bottom sheet on a phone.

### Flows
- [ ] No create or edit form sits open on a board, list or page; each opens in a window.
- [ ] A press on the scrim never closes a form window.
- [ ] Close, Cancel and Escape ask before discarding changes; leaving the screen asks too.
- [ ] A failed save keeps the window open with the text and shows one error.
- [ ] Nothing can leave a window while its save is in flight.
- [ ] Delete asks first, names the item, and focuses Cancel.
- [ ] Today's date is worked out in one place, in one time zone.
- [ ] At 375 px no screen scrolls sideways; only a toolbar row may.

### Words
- [ ] "Add <thing>" for create, "Save <thing>" for save, "Cancel" on form footers.
- [ ] Delete and Remove used by the rule; Edit and Rename by the rule.
- [ ] Sentences and empty states end with a full stop; buttons and labels do not.
- [ ] Errors read "<The thing> could not be <done>. Try again."

## How to judge

- **Meets** means the contract holds in practice, not that it matches the templates' look. A different but consistent style that passes the checks stays.
- **Partial** gets the smallest change in the existing file. Prefer adding a variant, a prop or a token to writing a new component.
- **Missing** gets a new component, written in the repo's stack and style, using its tokens.
- Two components doing one job (two button styles, three error styles) is a gap: keep the best one, bring it to contract, and move the others onto it. Delete the extras only when nothing uses them.
- Leave out anything that would change what the product does, stores or shows to the public. Say so in the report instead.

## Inventory table (the pass's output)

| Part | Status | Where | Gap | Planned change |
| --- | --- | --- | --- | --- |
| Tokens: status colours | Missing | `app/globals.css` | no danger / warning / success | add three tokens per theme, checked at 4.5 : 1 |
| Button | Partial | `components/Button.tsx` | no quiet kind, no focus ring | add `quiet` variant; focus ring in the interaction layer |
| Dialog shell | Meets | `components/Modal.tsx` | — | none |
| … | | | | |

Show the table before Pass 2. If the user asked only for an audit, stop here.
