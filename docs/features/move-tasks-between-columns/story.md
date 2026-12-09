# Move And Reorder Tasks

```gherkin
Feature: Move and reorder tasks on the board
  As the site owner
  I want to drag a task to another column or place, or move it with the keyboard or on-screen controls
  So that the board shows where each task is in my work

  Scenario: Owner drags a task into another column and it stays there after a reload
    Given the owner is signed in and the board has a task "Write the CV page" in "To do"
    And the "In progress" column holds one task
    When the owner drags "Write the CV page" into the "In progress" column below that task
    Then "Write the CV page" should show in "In progress" as the second task
    And after the owner reloads the page "Write the CV page" should still be second in "In progress"
    And "To do" should no longer show "Write the CV page"

  Scenario: Owner drags a task to a new place inside its column
    Given the owner is signed in and "To do" holds "Pay rent", "Book flights" and "Renew passport" in that order
    When the owner drags "Renew passport" above "Pay rent"
    Then "To do" should list "Renew passport", "Pay rent", "Book flights" in that order
    And after the owner reloads the page "To do" should still list them in that order

  Scenario: Owner moves a task with the keyboard only
    Given the owner is signed in and has focused "Book flights" in "To do" using the Tab key
    When the owner picks the task up with the Space key, moves it to the "In progress" column with the arrow keys and drops it with the Space key
    Then "Book flights" should show in "In progress"
    And the board should announce which column and place the task was dropped in

  Scenario: Owner moves a task with on-screen controls on a phone
    Given the owner is signed in on a screen 375 pixels wide
    And "Book flights" is the only task in "To do"
    When the owner opens "Book flights" and chooses "Move to" and then "Done"
    Then "Book flights" should show in "Done"
    And the board should not scroll sideways
    And after the owner reloads the page "Book flights" should still be in "Done"

  Scenario: Owner drops a task into a column that has no tasks
    Given the owner is signed in and the "Done" column holds no tasks
    And "Pay rent" is in "To do"
    When the owner moves "Pay rent" into the "Done" column
    Then "Done" should show "Pay rent" as its only task
    And "Done" should no longer show its empty-column message

  Scenario: A move that cannot be saved puts the task back and says so
    Given the owner is signed in and "Pay rent" is in "To do"
    And saving the move will fail
    When the owner drags "Pay rent" into the "In progress" column
    Then "Pay rent" should show in "To do" in its original place
    And the owner should see "The task could not be moved. It is back where it was."
    And no task should be missing from the board

  Scenario: The first task cannot be moved up and the last cannot be moved down
    Given the owner is signed in and "To do" holds "Pay rent" and "Book flights" in that order
    When the owner opens the move controls of "Pay rent" and then those of "Book flights"
    Then "Move up" should be unavailable for "Pay rent"
    And "Move down" should be unavailable for "Book flights"
    And no task should change place

  Scenario: Someone who is not the owner cannot move a task
    Given a visitor, or a Google account that is not the owner's, sends a request to move a task
    When the request reaches the site
    Then the request should be refused
    And no task should change place
    And no public page should show a task, a board or a move control
```

## Assumptions

1. Moving a task changes only its column and its place; no other field of the task changes. [auto]
2. A task dropped into a column goes where it was dropped; a task moved with "Move to" and no place chosen goes to the bottom of that column. [auto]
3. A drag released outside any column, or the Escape key during a keyboard move, leaves the task where it was and shows no error. [auto]
4. The on-screen controls are a "Move to" choice listing every column, plus "Move up" and "Move down" inside the column. They are available on every screen width, and on a phone they are the way to move a task. [auto]
5. The new place is saved when the drop finishes, with no separate Save button. A failed save shows one message, restores the task to its earlier place and keeps the rest of the board unchanged, so nothing is lost. [auto]
6. A task moved to a column that is not the first keeps all its other details; marking a column as finished, and what moving a task there means, belongs to `mark-a-done-column`, not to this story. [auto]
7. The slice relies on the Tasks section, its columns and the task cards that `task-board-columns` and `add-tasks-to-board` build; neither has a spec yet, so the board, the column names and a task's card are taken as described by those stories. [auto]
8. The board shows tasks in the order saved; two tasks never share a place, and a task added later goes to the bottom of its column as `add-tasks-to-board` decides. [auto]
9. A task that another browser tab has already deleted cannot be moved; the move fails like any failed save, and the board shows the task gone after the next load. The owner is the only user, so no merge of simultaneous edits is built. [auto]
10. Drag and drop uses the packages approved in intent §4 (`@dnd-kit`); they load only in the admin panel, and no public page loads them. [human: intent §4]
11. Only the owner may move a task; the server refuses every other request, including one sent without the panel. [human: intent §5]
12. Edge-case sweep, categories with no further scenario: [auto]
    - Boundaries: the first and last place are covered by the scenario above; a column of any size works the same, so N/A for a size limit, as no limit is set.
    - Invalid input: N/A — the owner picks a task and a column from the board and no text is typed; a request naming a column or place that does not exist is refused by the server, changes nothing and shows the failed-save message.
    - Duplicates: N/A — a move creates no task; dropping a task on its own place changes nothing, and assumption 8 keeps two tasks from sharing a place.
    - Navigation: N/A — a move happens on the board without leaving it; a reload shows the saved order, as the first two scenarios check, and no address changes.
    - Offline and time: a lost connection is a failed save, covered by the "cannot be saved" scenario; N/A for time, because no date or clock is read or shown by a move.

## Out of Scope

- Moving several tasks at once
- Dragging a column to a new place (columns are arranged by `task-board-columns`)
- Dragging a task into a sprint or onto a tag
- Marking a column as the done column and the finished date a move there would set
- Undoing a move
- Sorting a column by due date or priority

## Deferred

- Keeping a history of where a task has been — deferred, the intent asks for no task history
- Moving a task by dragging between two browser windows — deferred, one window is the only case the owner uses
