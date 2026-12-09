# Plan Work In Sprints

```gherkin
Feature: Plan work in sprints
  As the site owner
  I want to create sprints with a name and dates, put tasks in them and show only one sprint on the board
  So that I can plan a stretch of work and see only what belongs to it

  Scenario: Owner creates a sprint and puts a task in it
    Given the owner is viewing the Tasks board with the tasks "Renew passport" and "Water the pothos" and no sprints
    When the owner chooses "Add sprint"
    And types the name "Sprint 1"
    And chooses the start date 14 December 2026 and the end date 27 December 2026
    And saves
    And opens the task "Renew passport", chooses the sprint "Sprint 1" and saves
    Then the owner should see the sprint "Sprint 1", 14 Dec 2026 to 27 Dec 2026, in the list of sprints
    And "Renew passport" should show the sprint "Sprint 1"
    And "Water the pothos" should show no sprint
    And after reloading the page the sprint and both tasks should look the same

  Scenario Outline: Owner shows only one sprint on the board
    Given the owner is viewing the Tasks board
    And the sprint "Sprint 1" holds the task "Renew passport"
    And the sprint "Sprint 2" holds no task
    And the task "Water the pothos" is in no sprint
    When the owner chooses <view> in the sprint selector
    Then the board should show <tasks> in their own columns
    And the board should keep all of its columns
    And the board should say "<note>"

    Examples:
      | view       | tasks                                        | note                    |
      | "Sprint 1" | only "Renew passport"                        | Showing Sprint 1        |
      | "Sprint 2" | no task                                      | No tasks in this sprint. |
      | "All tasks" | "Renew passport" and "Water the pothos"     | Showing all tasks       |

  Scenario Outline: Owner's sprint is refused
    Given the owner is viewing the Tasks board
    And a sprint "Sprint 1" already exists
    When the owner tries to add a sprint with <input>
    Then the owner should see "<message>"
    And no sprint should be added
    And the form should still hold everything the owner typed

    Examples:
      | input                                                        | message                                          |
      | the name "   "                                               | A sprint needs a name.                           |
      | a name of 101 characters                                     | A sprint name can have at most 100 characters.   |
      | the name "sprint 1"                                          | A sprint with this name already exists.          |
      | no start date                                                | Choose a start date.                             |
      | the end date 13 December 2026 and the start date 14 December 2026 | The end date cannot be before the start date. |
      | the start date typed as "31 Feb 2026"                        | Choose a real date for the start date.           |

  Scenario: A failed save keeps the owner's sprint and says so
    Given the owner is adding a sprint and has filled in the name and both dates
    And the database cannot be reached
    When the owner saves
    Then the owner should see "The sprint could not be saved. Try again."
    And the form should still hold the name and both dates
    And the list of sprints should show no new sprint

  Scenario: Owner deletes a sprint and its tasks stay on the board
    Given the sprint "Sprint 1" holds the tasks "Renew passport" and "Book flights"
    When the owner chooses "Delete" on "Sprint 1"
    Then the owner should be asked to confirm and told that the tasks stay on the board
    When the owner confirms
    Then "Sprint 1" should no longer be in the list of sprints
    And "Renew passport" and "Book flights" should still be in the same columns, in the same order, showing no sprint
    And after reloading the page the sprint should still be gone and both tasks should still be there

  Scenario: Owner cancels deleting a sprint
    Given the sprint "Sprint 1" holds the tasks "Renew passport" and "Book flights"
    When the owner chooses "Delete" on "Sprint 1" and then cancels
    Then "Sprint 1" should still be in the list of sprints
    And "Renew passport" and "Book flights" should still show the sprint "Sprint 1"

  Scenario: A finished recurring task's next copy starts in no sprint
    Given the sprint "Sprint 1" holds the weekly recurring task "Water the pothos"
    When the owner moves "Water the pothos" to the done column
    Then "Water the pothos" should still show the sprint "Sprint 1"
    And its next copy should show no sprint
    And the sprint "Sprint 1" should still list only the finished "Water the pothos"
    And after reloading the page the next copy should still show no sprint

  Scenario Outline: Owner plans a sprint on a phone and in the dark theme
    Given the owner opens the Tasks board at 375px in the <theme> theme
    When the owner adds a sprint, puts a task in it and shows only that sprint
    Then the sprint form, the sprint selector and the board should be reachable and readable against the <theme> theme
    And the page should not scroll sideways

    Examples:
      | theme |
      | light |
      | dark  |

  Scenario: Nobody but the owner can see or change sprints
    Given a visitor who is not signed in, and a user signed in with another Google account
    When either of them tries to read, add, change or delete a sprint, or put a task in one
    Then each request should be refused
    And no sprint name or task title should be shown to them
    And no public page, feed or sitemap should contain the name "Sprint 1" or the title "Renew passport"
```

## Assumptions

1. A sprint has a name, a start date and an end date, all required. A task is in at most one sprint, or in none, and is put in a sprint by choosing "Sprint" in the task's own form. Sprints hold no points, status or goal. [auto]
2. The name is trimmed and has 1 to 100 characters. Two sprints cannot share a name once case is ignored, so the sprint selector never shows two lines that read the same. [auto]
3. Start and end are calendar dates chosen with the panel's date picker, with no time of day. The end may equal the start (a one-day sprint) but not come before it. Past dates are allowed, and sprints may overlap. The panel does not mark a sprint as current, upcoming or past, so no clock is read. [auto]
4. The sprint selector offers "All tasks" and each sprint by name, newest start date first. When the board opens, and after every reload, it shows all tasks; the chosen sprint is not stored. Choosing a sprint only hides tasks from view and changes nothing stored. [auto]
5. While one sprint is shown, a task added from a column goes into that sprint, so it does not vanish from the view the owner is in. A task added while "All tasks" is shown is in no sprint. [auto]
6. Deleting a sprint asks for confirmation, is permanent and takes its tasks out of the sprint without deleting or moving them. Cancelling changes nothing. [auto]
7. A refused or failed save keeps everything the owner typed, shows the message in the form and stores nothing. [human: intent §5]
8. Only the verified owner account may read or change sprints, and the server refuses every other request, including one sent without the panel. A sprint is not part of Publish or the "not live" list. [human: intent §2.4, §5]
9. The sprint form, list and selector are checked in the light and the dark theme at 1280 px and 375 px, using only the panel's own tokens. [human: intent §5]
10. Categories with no further scenario. Empty and zero state: with no sprint the selector offers only "All tasks" and the list says "No sprints yet." Boundaries: a name of exactly 100 characters is accepted, and the number of sprints is not capped for one person's list. Duplicates: a double tap on Save adds one sprint because Save is off while saving. State conflicts: a task deleted or a sprint deleted in another tab is refused like any failed save, and a finished task stays in its sprint. Navigation: a refresh with an unsaved form loses it, as the panel's other forms do. Offline and time: dates are plain calendar dates formatted in UTC, and no Singapore day is computed. Two tabs: the last save wins, and this stays at one person. [auto]

## Out of Scope

- The burndown chart, and any points, finished count or progress for a sprint (a later feature)
- Showing which sprint is current, upcoming or finished
- Moving a sprint's unfinished tasks into the next sprint
- Putting a recurring task's next copy in a sprint (the copy starts in no sprint)
- Filtering by sprint together with tags, priority, overdue or text (the filter feature)
- Sprints in the panel's global search, on the Overview or in the reminder
- Any other person, shared sprint or second account

## Deferred

- Changing a sprint's name or dates after it is created — the goal asks only to create and use sprints, and deleting a sprint keeps its tasks, so a typo costs the owner re-choosing the sprint on each task
- Remembering the chosen sprint between visits — deferred, the board opens on all tasks and one click picks the sprint again
- Putting several tasks in a sprint at once — deferred, not asked for and the board has one user
