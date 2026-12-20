# Shared Type, Button Kinds And Status Styles In The Admin Panel

```gherkin
Feature: Clear page titles, button kinds and error and status styles in the admin panel
  As the site owner
  I want each admin screen to have a clear title, buttons that look like what they do, and errors and statuses that are easy to read
  So that I find my place faster and do not press the wrong control

  Scenario: Owner sees a page title that stands out on each screen
    Given the owner is signed in to the admin panel
    When the owner opens Overview, Tasks, Subscriptions, Knowledge base and Experience in turn
    Then each screen shows one page title that is larger and heavier than the text under it
    And the card, area and column headings are heavier than body text but smaller than the page title

  Scenario: Owner can tell Publish apart from the quieter buttons
    Given the owner is signed in to the admin panel
    When the owner looks at the top bar and at a column with "Rename"
    Then "Publish" is the one button in the top bar filled with the dark ink colour
    And "Rename" and "Cancel" are plainer than "Publish"
    And a button still shows a visible ring when it is reached with the keyboard

  Scenario: Owner reads an error message in the light theme
    Given the owner is using the light theme
    When a save fails and the panel shows "The card could not be saved. Try again."
    Then the message appears in the one shared error style: red text on a light red tint with a red bar on its left
    And the message text reaches at least 4.5 : 1 contrast against its background

  Scenario: Owner reads the same error message in the dark theme
    Given the owner is using the dark theme
    When a save fails and the panel shows "The card could not be saved. Try again."
    Then the message appears in the same shared error style, with a lighter red
    And the message text reaches at least 4.5 : 1 contrast against its background
    And the message still reaches 4.5 : 1 right after the owner switches theme

  Scenario: Owner can tell a failed Publish without relying on colour
    Given the owner presses "Publish" while the site cannot be updated
    When the panel shows "Publish failed"
    Then the status shows its words and an alert icon as well as its red colour
    And the status text reaches at least 4.5 : 1 contrast against its background in both themes
    And a quiet confirmation such as "Saved" stays in plain muted text with no red

  Scenario: Typed text survives a failed save
    Given the owner has typed a new profile headline
    When the save fails
    Then the error message appears in the shared error style
    And the typed headline is still in its field
    And "Save" can be pressed again

  Scenario: The public site and the sign-in card look as before
    Given the new admin styles are in place
    When a visitor opens the home page and a blog post
    Then they look exactly as they did before
    And the sign-in card keeps its own colours and font
```

## Assumptions

1. The three status colours are red, orange and green, each with a light-theme and a dark-theme value; this slice adds them and uses red for errors, and the Overview and task labels that use orange and green are applied in later slices. [human: intent §6, decomposition Decision 10]
2. The type scale follows the proposal: page title 26 px at weight 650, card title 17 px at 600, area title 15 px at 600, status label at 700, body 16 px; defined once so a component's own rule still wins. [auto]
3. "Publish is the one ink-filled button" is asserted for the top bar only. Each form's Save and a page's one create button also become ink-filled when their windows arrive in later slices. [auto: narrows intent §6, Publish is the top bar's only ink-filled button; the slice asserts the top bar, the full line completes with `admin-shell-and-overview`]
4. Four button kinds exist (primary, secondary, quiet, add row). This slice sets the styles and applies them to the buttons that exist today; moving forms into windows is not done here. [auto]
5. The error style replaces every existing error look (about 22 styles in three looks) on the screens that exist today, with the same words; a message's wording changes only in the wording slice. [auto]
6. Contrast of at least 4.5 : 1 for status and error text is judged against the card colour in each theme, and a theme toggle must not leave a faded colour while it changes. [human: intent §5]
7. Sweep, empty and zero state: N/A, nothing here stores or lists data; an empty list keeps its own message.
8. Sweep, boundaries and precision: the longest page title or error message wraps inside its container with no sideways scroll at 375 px. [auto]
9. Sweep, invalid input: N/A, no input rule changes; a refused save only shows its message in the new style.
10. Sweep, duplicates and collisions: N/A, nothing is created.
11. Sweep, state and lifecycle conflicts: N/A, no stored value, rule or address changes.
12. Sweep, persistence failure: a failed save or failed Publish keeps typed text and shows the shared error style (scenarios 5 and 6); nothing new is stored in the browser.
13. Sweep, navigation and interruption: N/A, no new overlay or flow; a double press of a button behaves as today.
14. Sweep, offline and time: N/A, no date or network dependency is added.
15. Sweep, presentation and scale: the styles hold at 1440 px and 375 px with no sideways scroll, a status is never colour alone (its word and icon stay), and the focus ring stays visible; reduced motion needs nothing because no animation is added. [human: intent §5]
16. Sweep, multi-actor and permissions: N/A, the panel is owner-only and nothing about access changes.

## Out of Scope

- Moving create and edit forms into windows (the form window slice)
- The top bar layout, the side menu icons and the Overview status labels (the shell and Overview slice)
- Lane, card and due-label changes on the Tasks board
- The Subscriptions order, toolbar and yearly chart
- Wording changes such as Delete and Remove or "Add <thing>"
- Any change to the public site, the sign-in card, the system font or the existing palette
- A new feature, setting, data, route or dependency

## Deferred

- Applying orange and green status colours to Due this week, In progress and Due today — deferred to the shell and Overview and task board slices that own those labels
- Restyling the Knowledge base area switch — deferred to the wording and Knowledge base slice
