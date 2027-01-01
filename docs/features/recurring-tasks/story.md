# Repeat A Routine Task

```gherkin
Feature: Repeat a routine task
  As the owner
  I want a daily, weekly or monthly task to create its next copy when I finish it
  So that routine work comes back by itself

  Scenario: Owner sets a task to repeat weekly and it is still set after a reload
    Given the owner has a task "Water the plants" with a due date of 2026-03-10
    When the owner sets "Repeats" to "Weekly" and saves
    And the owner reloads the page
    Then the task "Water the plants" should show "Repeats: Weekly"

  Scenario: Owner finishes a weekly task and a fresh copy appears with the next due date
    Given the owner has a task "Water the plants" that repeats weekly and is due 2026-03-10
    And the task has the tag "Home", the priority "High", a points estimate of 3 and a description
    And the task has a checklist with 2 items, both ticked, a note and 25 minutes of time
    When the owner moves the task into the done column
    Then the board should show one new task "Water the plants" in the first column, due 2026-03-17
    And the new task should have the same tag, priority, points estimate and description
    And the new task should have the same 2 checklist items, both unticked
    And the new task should have no notes and no time
    And the original task should stay in the done column as finished

  Scenario Outline: Owner finishes a repeating task and the next due date follows its period
    Given today in Singapore is 2026-03-10
    And the owner has a task that repeats <repeats> and has <due>
    When the owner moves the task into the done column
    Then the new task should be due <next>

    Examples:
      | repeats | due                  | next       |
      | daily   | a due date 2026-03-10 | 2026-03-11 |
      | weekly  | a due date 2026-03-10 | 2026-03-17 |
      | monthly | a due date 2026-03-10 | 2026-04-10 |
      | monthly | a due date 2026-01-31 | 2026-02-28 |
      | weekly  | a due date 2026-03-01 | 2026-03-08 |
      | daily   | no due date           | 2026-03-11 |
      | weekly  | no due date           | 2026-03-17 |
      | monthly | no due date           | 2026-04-10 |

  Scenario: Owner finishes a task that does not repeat and no copy appears
    Given the owner has a task "Book the dentist" with "Repeats" set to "None"
    When the owner moves the task into the done column
    Then the board should show no new task "Book the dentist"
    And the first column should hold the same tasks as before

  Scenario: Owner finishes the same repeating task in two tabs and only one copy appears
    Given the owner has a task "Water the plants" that repeats weekly and is due 2026-03-10
    And the owner has the board open in two browser tabs
    When the owner moves the task into the done column in both tabs at the same moment
    Then the board should show exactly one new task "Water the plants" after a reload

  Scenario: Owner reopens a finished repeating task and finishes it again without a second copy
    Given the owner has finished a weekly task "Water the plants" and its copy is on the board
    When the owner moves the task out of the done column and back into it
    Then the board should still show exactly one new task "Water the plants" made from it
    And the new task should keep its due date

  Scenario: Owner's finish does not save and no copy is made
    Given the owner has a task "Water the plants" that repeats weekly and is due 2026-03-10
    And saving to the server will fail
    When the owner moves the task into the done column
    Then the owner should see a message that the move was not saved
    And the task should stay in its original column
    And the board should show no new task "Water the plants"
```

## Assumptions

1. The finish is the move into the done column that `mark-a-done-column` provides; this slice adds no finish button and no tick box of its own. [auto]
2. "Repeats" is one choice with four values, None, Daily, Weekly and Monthly, set in the task's edit form, and None is the default for every task, old ones included. [auto]
3. The next due date is the old due date plus one day, seven days or one calendar month, and a month that is too short gives the last day of that month (2026-01-31 becomes 2026-02-28). [auto]
4. A task with no due date gets the finish day in Singapore time plus the period, so finishing at 23:30 UTC on 2026-03-09 counts as 2026-03-10. The finish day is never taken from the browser's own zone. [auto]
5. A task finished late still gets the old due date plus one period, so the copy can already be overdue; it is not moved to a date after today. [auto]
6. The copy takes the same title, description, tags, priority, points estimate, and the same checklist items, all unticked. It has no notes, no time entries and no finished date. It also carries the original's links and has no sprint; the later slices `task-sprints` and `link-tasks-to-notes-and-posts` assert what a copy does with sprint and links, and no scenario here does. Where a slice that owns one of these has not been built yet, the copy simply has none of them. [human: intent §2.4]
7. The copy is added at the bottom of the first column, whatever column the original sat in before it moved. [auto]
8. The original stays in the done column, keeps its own checklist ticks, notes and time, and no longer repeats anything; only the copy carries the "Repeats" choice forward. [auto]
9. Each finished task makes at most one copy for as long as it exists: moving it out of the done column and back in does not make another, and deleting the copy does not make a new one on the next finish. [human: intent §5]
10. The copy and the finish are saved together or not at all, so a failed save shows the owner's task unmoved with no copy, and the owner can try again. [human: intent §5]
11. When two tabs finish the same task at the same moment, the server decides which one finished it first, the other changes nothing, and the second tab shows the board as the first one left it after its next reload. [auto]
12. Changing "Repeats" on a task after it has been finished changes nothing on the copy that was already made. [auto]
13. Setting "Repeats" on a task that is already in the done column does not make a copy on its own; a copy comes only from a move into that column. [auto]
14. A task keeps repeating without end; there is no end date and no count. [auto]
15. Finished tasks are never treated as overdue or due, as `mark-a-done-column` and `show-overdue-tasks` decide, so a repeating task stops showing in those places the moment it is finished and its copy takes over. [auto]
16. The "Repeats" field and the finished copy are visible only in the signed-in panel, work at 375 px wide with no sideways scrolling and read correctly in the light and dark themes. [human: intent §5]

## Out of Scope

- Repeats on other schedules, such as every second week, on set weekdays or on the last day of the month
- A calendar-driven job that creates tasks without the owner finishing anything
- Stopping a repeat after a date or a number of copies
- Copying notes, time entries or the sprint onto the next task
- A history of the copies a task has made
- A "skip this one" or "finish without a copy" action
- Showing the copy's due date on the Overview or in a reminder; those slices read it like any other task

## Deferred

- Catching up several missed periods at once, such as a daily task left a week unfinished — deferred until the owner finds one copy a finish too few
- Choosing which column the copy lands in — deferred, the first column is enough for one person
- Undoing a finish and removing its copy in one step — deferred, the owner can delete the copy with the normal delete
