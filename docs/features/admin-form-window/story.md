# Create And Edit Forms In A Window

```gherkin
Feature: Create and edit forms open in a window over the page
  As the site owner
  I want adding or changing anything in the admin panel to happen in a window on top of the page
  So that boards and lists show only their items and no form sits open among them

  Scenario: Owner adds a task in a window
    Given the owner is on the Tasks section and no form is open on the page
    When the owner chooses to add a task
    Then a window opens over the page with a "Save task" button and a "Cancel" button
    When the owner types a title and chooses "Save task"
    Then the window closes
    And the new task appears on the board

  Scenario: Owner changes a list entry in a window with its saved values filled in
    Given the owner is on a list section with an entry titled "Backend engineer"
    When the owner chooses to change that entry
    Then a window opens over the list showing the title "Backend engineer" and the entry's other saved values
    And the list itself shows no form

  Scenario: The window opens as a bottom sheet on a phone
    Given the owner is using a 390 px wide screen on the Subscriptions section
    When the owner chooses to add a subscription
    Then the form opens as a sheet rising from the bottom of the screen
    And "Save subscription" and "Cancel" can both be reached by touch
    And the page does not scroll sideways

  Scenario: Owner taps outside the window with typed text
    Given the owner has opened the window to add a note and typed "Week 3 revision"
    When the owner taps or clicks on the page outside the window
    Then the window stays open
    And the title still reads "Week 3 revision"

  Scenario: Owner cancels with unsaved text
    Given the owner has opened the window to add a tag and typed "urgent"
    When the owner chooses "Cancel" or presses Escape
    Then the owner is asked whether to discard what was typed
    And choosing to keep editing leaves the window open with "urgent" in place
    And choosing to discard closes the window and adds no tag

  Scenario: A failed save keeps the window and everything typed
    Given the owner has opened the window to add a repayment and filled in every field
    And the save fails
    When the owner chooses "Save repayment"
    Then the window stays open with every field as typed
    And one error message is shown in the panel's error style
    And "Save repayment" can be pressed again

  Scenario: A required field is left empty
    Given the owner has opened the window to add a spending card
    When the owner leaves the name empty and chooses "Save card"
    Then the window stays open
    And a message says the name is needed
    And nothing is saved

  Scenario: Owner presses Save twice in quick succession
    Given the owner has filled in the window to add a task titled "Pay rent"
    When the owner presses "Save task" twice quickly
    Then the board shows one task titled "Pay rent"
```

## Assumptions

1. "Every form" means the create and change forms of a task, column, tag, note, list entry (Experience, Projects, Certifications, Tech stack, Blog posts), subscription, income, spending amount, repayment, spending card and subscription tag; the Profile single-record editor, search boxes and the Assistant box are not in a window. [auto]
2. The window and its bottom-sheet form under 640 px reuse the existing task dialog shell; no dialog library is added (decomposition decision 3). [human: intent §8]
3. Tapping or clicking outside never closes the window, with or without typed text; only Cancel, Close or Escape do, and they ask first only when text has been typed or changed. [human: intent §2.4]
4. Button words stay as today except that each form's save button reads "Save <thing>" and the add button reads "Add <thing>"; the rest of the wording table is applied by a later slice. [auto]
5. Window errors use the shared error style and status reading from the type-and-status slice; this slice adds no new colour. [auto]
6. A successful save closes the window and leaves the owner on the same screen with the list or board updated; a refresh with the window open loses unsaved text, as with any open form today. [auto]
7. What each form saves, where and when is unchanged: no new field, route, stored value or check; the same checks that refuse a field today refuse it in the window, with the same messages. [human: intent §2.4, §5]
8. Empty and zero state, boundaries of field lengths, duplicate names, a record removed in another tab, offline, dates and time zones, and two actors are unchanged by moving a form into a window, so no scenario of their own; the existing editors' messages apply. N/A for categories 1, 2, 4, 5, 8 and 10. [auto]
9. Keyboard use: focus moves into the window when it opens, stays inside while open, and returns to the control that opened it on close; the window has visible focus and the same reduced-motion behaviour as the existing task dialog. [auto]
10. Existing end-to-end specs that fill a form inline are updated to open the window first, keeping every assertion; none is deleted, skipped or loosened. [human: intent §4]
11. A window already open is closed by navigating to another section only after the discard question if text was typed. [auto]

## Out of Scope

- Task board lanes, due labels and the board's look (next slices)
- Subscriptions order, toolbar and the yearly chart
- The wording table beyond "Add <thing>" and "Save <thing>", and the Knowledge base switch
- Any new field, section, setting, route or stored data
- Changes to the public site

## Deferred

- Autosave of a half-typed window across a refresh — deferred, the panel keeps no draft of an open form today
