# Filter The Board

```gherkin
Feature: Filter the board by tag, priority, overdue and text
  As the site owner
  I want to narrow the Tasks board by tag, priority, overdue and a word I type
  So that I can focus on one kind of work and then get the whole board back

  Scenario: Owner filters the board by a tag
    Given the owner is signed in and the board holds a task tagged "Study" and a task tagged "Site"
    When the owner chooses the tag "Study" in the filters
    Then the board should show the task tagged "Study"
    And the board should not show the task tagged "Site"
    And the owner should see "1 of 2 tasks"

  Scenario: Owner combines tag, priority and overdue
    Given the board holds an overdue "High" task tagged "Study"
    And the board holds an overdue "Low" task tagged "Study"
    And the board holds a "High" task tagged "Study" that is not overdue
    When the owner chooses the tag "Study", the priority "High" and "Overdue"
    Then the board should show only the overdue "High" task tagged "Study"
    And the owner should see "1 of 3 tasks"

  Scenario: Owner searches the board by a word
    Given the board holds a task titled "Renew passport" and a task titled "Write blog post" whose description mentions "PASSPORT photos"
    When the owner types "passport" in the text filter
    Then the board should show both tasks
    And the board should not show other tasks

  Scenario: No task matches the filters
    Given the board holds tasks and none is tagged "Health"
    When the owner chooses the tag "Health"
    Then the owner should see "No tasks match these filters"
    And the owner should see a "Clear filters" button
    And no task should be deleted or changed

  Scenario: Owner clears the filters
    Given the owner has chosen a tag, a priority, "Overdue" and typed a word
    When the owner chooses "Clear filters"
    Then every task should show on the board again in its column and place
    And no filter should stay chosen

  Scenario: Filters are gone after a reload
    Given the owner has chosen the tag "Study" in the filters
    When the owner reloads the page
    Then the board should show every task
    And no filter should be chosen

  Scenario: Owner filters the board at phone width
    Given the owner is signed in on a screen 375 pixels wide
    When the owner opens the filters and chooses a tag
    Then the filters should fit the screen without sideways scrolling
    And the filtered board should read correctly in the light and the dark theme
```

## Assumptions

1. The filters are a tag, a priority, "Overdue" and a text box. The owner picks at most one tag and one priority. [auto]
2. The filters combine with AND: a task shows only when it matches every filter that is chosen. [auto]
3. The text filter ignores upper and lower case and matches a task's title or description. Checklist items and notes are not searched. [auto]
4. "Overdue" uses the rule of the overdue story: a task counts when its Singapore due day has passed, and a finished task is never overdue. [auto]
5. Filtering hides tasks on screen only. It never changes, moves or deletes a task, and every column stays visible, empty if nothing in it matches. [auto]
6. The filters are applied in the browser on the tasks already loaded. They are not saved, and a reload starts with no filter. [auto]
7. A count such as "1 of 3 tasks" shows while any filter is chosen, and is announced to screen readers. [auto]
8. If the owner deletes the chosen tag in the tag manager, the tag filter is dropped and the board shows the tasks the other filters still match. [auto]
9. When a sprint is shown, the filters narrow the tasks of that sprint only. [auto]
10. Dragging and the on-screen move controls still work on a filtered board, and a task moved while filtered keeps its place among the hidden tasks. [auto]
11. Sweep closes: category 1 is the "No task matches" scenario; category 2 is N/A, there is no numeric input and the longest word typed only scrolls inside the text box; category 3 is N/A, a text box accepts any characters and a blank box means no filter; category 4 is N/A, choosing a filter twice changes nothing; category 5 is assumption 8; category 6 is N/A, nothing is stored; category 7 is the reload scenario, and back and forward leave the filters as they are because they have no address; category 8 is N/A, the filters work on loaded tasks, and the only date is the overdue rule; category 9 is the phone-width scenario with keyboard-reachable controls and the count announced; category 10 is N/A, one owner and no sharing. [auto]

## Out of Scope

- Filtering by due date range, column, estimate or sprint
- Choosing more than one tag or priority at once
- Saving a filter or giving it an address
- Searching checklist items, notes or time
- Searching across sections of the panel (global search)

## Deferred

- Remembering the last filters between visits — deferred until the owner asks, it needs a stored setting
- Filtering by "Due today" and "Due this week" — deferred, the Overview card already lists them
