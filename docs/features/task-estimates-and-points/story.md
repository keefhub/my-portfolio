# Estimate A Task In Points

```gherkin
Feature: Estimate a task in points
  As the site owner
  I want to give a task a points estimate and see the points total of each column
  So that I can see how much work a column holds

  Scenario: Owner gives a task a points estimate
    Given the owner is signed in and has a task "Write the Ask chapter" with no estimate
    When the owner enters "5" in the "Points" field of the task and saves it
    Then the task should show "5 points"
    And after the owner reloads the panel the task should still show "5 points"

  Scenario: Owner sees the points total of each column on a phone
    Given the owner is signed in on a screen 375 pixels wide
    And the column "To do" holds a task with 3 points and a task with 5 points
    And the column "In progress" holds a task with 8 points
    When the owner opens the Tasks section
    Then the column "To do" should show "8 points"
    And the column "In progress" should show "8 points"
    And the board should not scroll sideways

  Scenario: Owner clears an estimate and the column total drops
    Given the owner is signed in and the column "To do" holds a task with 3 points and a task with 5 points
    When the owner empties the "Points" field of the 5 point task and saves it
    Then that task should show no points
    And the column "To do" should show "3 points"

  Scenario: A column whose tasks have no estimate shows zero points
    Given the owner is signed in and the column "Done" holds one task with no estimate
    When the owner opens the Tasks section
    Then the column "Done" should show "0 points"

  Scenario Outline: Owner enters a points value that is refused
    Given the owner is signed in and is editing the task "Write the Ask chapter" with 5 points
    When the owner enters "<value>" in the "Points" field and saves it
    Then the owner should see "Points must be a whole number from 0 to 999"
    And the "Points" field should still show "<value>"
    And after the owner reloads the panel the task should still show "5 points"

    Examples:
      | value |
      | -1    |
      | 2.5   |
      | abc   |
      | 1000  |

  Scenario: Saving an estimate fails
    Given the owner is signed in and is editing the task "Write the Ask chapter" with 5 points
    And the owner has entered "8" in the "Points" field
    When the save fails because the server cannot be reached
    Then the owner should see that the estimate was not saved
    And the "Points" field should still show "8"
    And after the owner reloads the panel the task should still show "5 points"

  Scenario: A request to set an estimate without the owner's sign-in is refused
    Given a visitor is not signed in as the owner
    When the visitor sends a request to set 5 points on a task
    Then the request should be refused
    And the task should keep its earlier estimate
```

## Assumptions

1. A points estimate is optional and is a whole number from 0 to 999. A task with no estimate and a task with 0 points both count as zero in a column total, but a task with no estimate shows no points. [auto]
2. The estimate is a field on the task form next to the title, description, priority and due date, and it saves with them through the same save. [auto]
3. A column's total is the sum of the estimates of the tasks currently in it, shown in the column header as "N points" ("1 point" for one). The total follows the tasks, so a task that is edited, moved or deleted changes it after that change is saved. [auto]
4. A value with spaces around it is trimmed before it is checked; an empty field means no estimate. [auto]
5. The refusal message appears next to the field, keeps what the owner typed, and changes nothing that was saved. A failed save keeps the owner's input and says so (intent §5, no loss on a failed save). [human: intent §5]
6. Saving the same estimate twice, by a double click or from two tabs, leaves one estimate on the task; the last save wins, as the board has one user. [auto]
7. Points totals and the "Points" field use panel tokens only, read correctly in the light and the dark theme, and wrap inside a column on a screen 375 pixels wide (intent §5). [human: intent §5]
8. The estimate is never sent to DeepInfra or Anthropic and appears on no public page, feed or sitemap (intent §5). [human: intent §5]
9. The same estimate is what the sprint burndown later counts; this slice stores it and shows column totals only. [auto]
10. Every request that sets or reads an estimate needs the owner's sign-in; the server refuses any other request, including one sent without the panel (intent §5). [human: intent §5]

11. Edge-case sweep, categories with no further scenario. [auto]
    - State: N/A — a task's estimate has no state of its own beyond set or empty; a task that is moved or deleted changes the column totals as assumption 3 says, and moving and deleting are scenarios of their own stories.
    - Navigation: N/A — the estimate is a field of the task form, so leaving the form with an unsaved estimate is covered by the panel's existing leave guard and save state (cms-editor-save-state); this slice adds no page, route in the address bar, or tab of its own.
    - Offline and time: N/A — the offline case is the scenario "Saving an estimate fails" (the server cannot be reached, input kept, nothing saved); an estimate holds no date or time, so no day boundary, time zone or expiry applies, and a save that is slow ends the same way as the last-save-wins rule in assumption 6.

## Out of Scope

- A points total for a sprint or for the whole board
- Fractional or custom point scales such as T-shirt sizes
- Hours or days as an estimate; time spent is a separate feature
- Showing points on the Overview card
- Filtering or sorting the board by points

## Deferred

- The burndown chart that counts points over a sprint's days — deferred to the sprint burndown feature, which needs sprints and a done column first
- Bulk edit of estimates on several tasks — deferred, not asked for and the board has one user
