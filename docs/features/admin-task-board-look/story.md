# Task Board Lanes And Due Labels

```gherkin
Feature: The task board shows only its tasks, with overdue and due-today work easy to spot
  As the site owner
  I want the Tasks board to read as tinted lanes of cards with quiet actions and clear due labels
  So that I can see my work, and the work that is late or due now, at a glance on a desk or a phone

  Scenario: Owner opens the board and sees lanes of tasks with no form open
    Given the owner has the columns "To do", "In progress" and "Done" holding tasks
    When the owner opens the Tasks section
    Then each column should show as its own tinted lane with its name and its points total on one line
    And each lane should end with an "Add task" row
    And no form should be open on the page

  Scenario: Column actions read as quiet text actions
    Given the owner has opened the Tasks section
    When the owner looks at the header of the "To do" lane
    Then "Rename", "Delete" and "Mark as done" should each be offered as a small text action
    And choosing "Rename" should open the rename form in a window over the board

  Scenario: Overdue task card leads with a red Overdue label and an alert icon
    Given a task "Renew passport" is due yesterday and sits in the "To do" lane
    When the owner views the board
    Then the card for "Renew passport" should open with the label "Overdue" and an alert icon
    And the label should use the same red as "Overdue" in My tasks on the Overview
    And the card should show exactly one such line

  Scenario: Due-today task card leads with an orange Due today label
    Given a task "Pay rent" is due today and sits in the "To do" lane
    When the owner views the board
    Then the card for "Pay rent" should open with the label "Due today" and an icon
    And the label should use the same orange as "Due this week" in My tasks on the Overview

  Scenario: Priority and due date show as chips on a plain card
    Given a task "Write report" has priority "High" and a due date in the future
    When the owner views the board
    Then the card should show "High" and the due date as separate chips
    And the card should show no "Overdue" or "Due today" label

  Scenario: Finished task never shows an Overdue or Due today label
    Given a task "Send invoice" was due last week and sits in the done column
    When the owner views the board
    Then the card for "Send invoice" should show neither "Overdue" nor "Due today"

  Scenario: Board on a phone keeps every lane and action reachable without sideways page scroll
    Given the owner opens the Tasks section on a 375 px wide screen
    When the owner scrolls through the lanes
    Then the page itself should not scroll sideways
    And a task with a very long title should wrap inside its card without widening the lane
    And a lane holding many tasks should scroll within the board, not push the page
    And "Add task", "Rename", "Delete" and "Mark as done" should each be reachable by touch
```

## Assumptions

1. Only the look of the lanes, the add row, the column actions, the card chips and the due labels changes; what the board loads, saves, moves, filters or counts stays as it is. [human: intent §1]
2. The "Add task", "Rename", "Add column" and "Manage tags" forms already open in the shared window from the form-window slice; this slice only places their triggers in the new lane layout. [auto]
3. The "Overdue" and "Due today" labels use the red, orange and icon of the status labels from the earlier styles and Overview slices, and a status is never shown by colour alone, so each carries its word and an icon. [human: intent §5]
4. An overdue or due-today label replaces nothing and adds one line to its card, as the due labels do today. [auto]
5. The rule for when a label shows (due date, column, finished day, today's Singapore day) is unchanged; a finished task shows neither label. [human: intent §3]
6. The column's "Delete" keeps today's confirmation and its refusal for a column that still holds tasks; only its wording position and look change. [auto]
7. On a phone the lanes keep the layout the board has today (stacked or scrolled within the board); only the board's own area may scroll, never the page. [auto]
8. The word for the column action stays whatever the wording slice later sets; this slice does not rewrite words beyond the labels named above. [auto]
9. Sweep of the remaining edge-case categories. Boundaries (a long title, many tasks in a lane) are covered by the phone scenario. Invalid input: N/A — this slice adds no field and no typing; the forms and their rules are the form-window slice's and the existing ones. Duplicates: N/A — nothing is created or named by this slice; column and task name rules are unchanged. Offline and time: N/A — the due labels still come from the server's clock as today and a board left open past midnight keeps its labels until reloaded, unchanged; a failed load or save shows today's messages. Navigation: N/A — no route, link or focus order changes, only where the triggers sit. Multi-actor: N/A — one owner, and nothing about saving or moving changes. Permissions and persistence: N/A — nothing is stored or newly read. [auto]

## Out of Scope

- Any change to what the board saves, moves, filters, repeats or counts
- The form window itself, its Save and Cancel buttons and its outside-click rule (an earlier slice)
- The Overview's My tasks card (an earlier slice)
- The Subscriptions "Coming up soon" label (its own slice)
- Wording-table changes such as Remove to Delete everywhere (the wording slice)
- Any new task field, column kind or setting
- Any public page change

## Deferred

None.
