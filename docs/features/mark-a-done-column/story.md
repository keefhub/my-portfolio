# Mark A Done Column

```gherkin
Feature: Mark which column means finished
  As the owner
  I want to mark one column of my task board as the done column
  So that a task moved there counts as finished, with the day it was finished

  Scenario: Owner marks a column as the done column
    Given the owner is signed in and has opened the Tasks section
    And no column is marked as the done column
    When the owner chooses "Mark as done column" on the column "Shipped"
    Then the column "Shipped" should show a "Done column" label
    And after the owner reloads the page the column "Shipped" should still show the "Done column" label

  Scenario: Marking another column moves the mark, also on a phone
    Given the owner is using a 375 px wide screen
    And the column "Done" is marked as the done column
    When the owner chooses "Mark as done column" on the column "Shipped"
    Then the column "Shipped" should show the "Done column" label
    And the column "Done" should no longer show the "Done column" label
    And the page should not scroll sideways

  Scenario: A task moved into the done column shows the day it finished in Singapore time
    Given the column "Done" is marked as the done column
    And the task "Renew passport" is in the column "To do"
    And it is 23:30 UTC on 2026-12-07, which is 2026-12-08 in Singapore
    When the owner moves "Renew passport" to the column "Done"
    Then "Renew passport" should show as finished on "8 Dec 2026"
    And after the owner reloads the page it should still show as finished on "8 Dec 2026"

  Scenario: A task moved out of the done column is no longer finished
    Given the column "Done" is marked as the done column
    And the task "Renew passport" is in the column "Done" and shows as finished
    When the owner moves "Renew passport" to the column "In progress"
    Then "Renew passport" should not show as finished
    And it should show no finish date

  Scenario: Marking a column that already holds tasks finishes those tasks
    Given the column "Shipped" holds the tasks "Pay rent" and "Book dentist"
    And neither task shows as finished
    When the owner chooses "Mark as done column" on the column "Shipped"
    Then "Pay rent" and "Book dentist" should show as finished on today's date in Singapore

  Scenario: A failed save keeps the old done column and says so
    Given the column "Done" is marked as the done column
    And saving to the server will fail
    When the owner chooses "Mark as done column" on the column "Shipped"
    Then the owner should see a message that the done column could not be saved
    And the column "Done" should still show the "Done column" label
    And no task should have changed

  Scenario: A request to mark a done column without the owner's sign-in is refused
    Given the request does not carry the owner's sign-in
    When it asks the server to mark the column "Shipped" as the done column
    Then the server should refuse the request
    And no column should be marked as the done column
```

## Assumptions

1. The done column is a mark on one column; at most one column carries it, so marking another column moves the mark. [auto]
2. On first use the board is created with the columns "To do", "In progress" and "Done". "Done" is marked as the done column when it exists and no column is marked. An existing board whose "Done" column is unmarked gets the mark the same way, and any other board starts with no done column until the owner marks one. [auto]
3. A task finishes when it enters the done column, by a move or by marking a column that already holds it. Its finish date is the Singapore day of that moment, shown in the form "8 Dec 2026". [auto]
4. A task that leaves the done column, or sits in a column that stops being the done column, shows no finish date. The move is the only change; nothing else on the task is touched. [auto]
5. The owner can clear the mark from the done column with "Clear done column". Tasks in it then show no finish date. With no done column marked, no task counts as finished. [auto]
6. Marking, moving and clearing are repeatable: choosing "Mark as done column" on the column that already has the mark changes nothing, and a second click or a second tab leaves one done column and one finish date per task. [auto]
7. Marking a column that holds no tasks changes no task; it only sets the mark. [auto]
8. A column that holds tasks cannot be removed (standing rule from `add-tasks-to-board`); this slice does not change that rule, so a done column that holds tasks cannot be removed either. An empty done column can be removed, and the board then has no done column. [auto]
9. Moving a task is the existing move from `move-tasks-between-columns`, by drag, keyboard or on-screen controls. This slice adds the finish date to that move and does not change how the move works. It is recorded as an assumption because that story has no spec yet. [auto]
10. The finished state is read by later slices (recurring tasks, overdue, burndown and the Overview); this slice only records it and shows it on the task. [auto]
11. Edge-case sweep, empty and zero state: with no done column marked the board shows "Mark as done column" on every column and no finish dates (covered by the first scenario). [auto]
12. Edge-case sweep, boundaries: the finish date is a calendar day with no time of day shown; the 23:30 UTC case covers the Singapore day boundary. A task has at most one finish date at a time. [auto]
13. Edge-case sweep, invalid input: there is no typed input in this slice, so there is nothing to validate; the column is chosen from the board. [auto]
14. Edge-case sweep, duplicates and collisions: covered by assumptions 1 and 6. [auto]
15. Edge-case sweep, state and lifecycle: a column renamed after it was marked keeps the mark, because the mark belongs to the column and not to its name. A column removed while empty takes its mark with it (assumption 8). [auto]
16. Edge-case sweep, persistence failure: covered by the failed-save scenario. A failed move into or out of the done column leaves the task where it was with its old finish state, in line with the move story's failed-save rule. Reads that fail show an error, not an empty board. [auto]
17. Edge-case sweep, navigation and interruption: the mark and each finish date are saved on the server before they are shown as saved, so a reload keeps them. A double tap on "Mark as done column" is the repeat case of assumption 6. [auto]
18. Edge-case sweep, offline and time: all days are Singapore days; the due date and sprint date formats stay UTC calendar dates and are not touched here. Offline, the save fails and the failed-save rule applies. [auto]
19. Edge-case sweep, presentation and scale: the "Done column" label is text, not colour alone; the screen reader announces it. The control is reachable by keyboard, works at 375 px with no sideways scrolling and reads correctly in the light and dark themes, using only the admin tokens. [human: intent §5]
20. Edge-case sweep, multi-actor and permissions: only the owner's verified Google account can mark a done column or see a finish date; the server refuses any other request, including one sent without the panel. A finish date appears on no public page, feed or sitemap. The only concurrency case is two tabs, which assumption 6 settles. [human: intent §5]
21. Hard constraint on losing tasks: marking or clearing a done column never deletes a task, a checklist item, a note, a time entry or a link; a failed save keeps the owner's choice and says so. [human: intent §5]

## Out of Scope

- Showing a task as overdue or due today, and leaving finished tasks out of it
- Creating the next copy of a recurring task when it is finished
- The burndown chart and sprint views
- The "My tasks" card on the Overview
- Reminders, and leaving finished tasks out of them
- Several done columns, or a per-task "finished" tick outside the done column
- Reopening, archiving or hiding finished tasks
- Editing the finish date by hand
- Version history of tasks

## Deferred

- Hiding finished tasks from the board after some days: deferred until the owner finds the done column too long
- Showing how long a task took from start to finish: deferred, time tracking already covers time spent
