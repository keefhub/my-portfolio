# See A Sprint's Burndown

```gherkin
Feature: See a sprint's burndown
  As the site owner
  I want a burndown chart of the points still left over a sprint's days
  So that I can see whether the sprint is on track

  Scenario: Owner sees points left each day against an ideal line
    Given the sprint "Sprint 12" runs from "2026-12-07" to "2026-12-11"
    And "Sprint 12" holds three tasks of 5 points each and none is finished
    And it is "2026-12-08" in Singapore
    When the owner opens the Burndown for "Sprint 12"
    Then the owner should see one point for each day from "7 Dec" to "11 Dec"
    And the line of points left should read 15 on "7 Dec" and on "8 Dec"
    And the ideal line should fall from 15 on "7 Dec" to 0 on "11 Dec"
    And the days after today should have no point on the line of points left

  Scenario: Owner finishes a task late in a Singapore day
    Given "Sprint 12" holds three tasks of 5 points each
    And the owner moves one task into the Done column at 23:30 on "2026-12-08" Singapore time
    When the owner opens the Burndown for "Sprint 12"
    Then the points left should read 10 on "8 Dec"
    And the points left should read 15 on "7 Dec"

  Scenario: Owner moves a finished task back out of the Done column
    Given a task of 5 points in "Sprint 12" was finished on "2026-12-08"
    And the Burndown shows 10 points left on "8 Dec"
    When the owner moves that task back to "In progress"
    And the owner opens the Burndown for "Sprint 12"
    Then the points left should read 15 on "8 Dec"

  Scenario: Task with no estimate counts as one point on the burndown
    Given "Sprint 12" holds two tasks with no points estimate
    When the owner opens the Burndown for "Sprint 12"
    Then the points left on the first day should read 2
    And the Burndown should say that tasks without an estimate count as 1 point
    And the points total of each column on the board should not change

  Scenario: Owner opens the burndown of a sprint with no tasks
    Given the sprint "Sprint 13" holds no tasks
    When the owner opens the Burndown for "Sprint 13"
    Then the owner should see "No tasks in this sprint yet"
    And no chart should be drawn

  Scenario: Someone who is not the owner asks for a burndown
    Given a visitor who is not signed in as the owner
    When the visitor asks for the burndown of any sprint
    Then the visitor should be refused
    And no task title, sprint name or point should be shown

  Scenario: Owner points at or focuses a day on the chart
    Given "Sprint 12" holds three tasks of 5 points each and none is finished
    And it is "2026-12-08" in Singapore
    When the owner points at "8 Dec" on the chart, or moves to it with the keyboard
    Then the chart should show a readout for "8 Dec" with 15 points left
    And moving away from "8 Dec" should hide the readout

  Scenario: Owner reads the burndown on a phone in either theme
    Given the owner uses a screen 375 px wide
    And "Sprint 12" holds tasks with points
    When the owner opens the Burndown for "Sprint 12" in the light theme and again in the dark theme
    Then the page should not scroll sideways
    And the points left for each day should be readable as text, not only as a line
    And the line of points left should be told apart from the ideal line by more than colour
```

## Assumptions

1. The Burndown opens from the sprint the owner has chosen on the board, and covers that sprint only. [auto]
2. The chart has one point for each Singapore day from the sprint's start date to its end date, both days included. [auto]
3. Points left on a day are the points of the sprint's tasks not in the Done column at the end of that Singapore day; a task finished on a day stops counting from that day. [auto]
4. A task with no estimate counts as 1 point on the burndown only; the points shown on the board and in column totals stay as the owner set them. [auto]
5. The ideal line is a straight line from the sprint's total on the start day to 0 on the end day. [auto]
6. The points-left line stops at today in Singapore time; days still to come show the ideal line only. A sprint that has not started shows the ideal line and no points-left line, and a sprint that has ended shows every day. [auto]
7. The chart is worked out from the sprint's tasks as they are now, with their finished dates. A task added to the sprint later counts from the start day, and a task taken out stops counting on every day; no record of past scope changes is kept. [auto]
8. A finished date is the Singapore day the task entered the Done column, as set by the done-column slice; this slice only reads it. [auto]
9. The chart is drawn with the owner-approved chart library [human: intent §4], and sits beside a plain list of the days and their points so the numbers can be read without the chart. [auto]
10. Day labels use the same short date form as the rest of the board, formatted so a date shows the same day for every viewer. [auto]
11. Opening the Burndown only reads; it changes no task, no sprint and no column. [auto]
12. If the sprint's tasks cannot be read, the owner sees an error and not an empty chart, so a failed read is never mistaken for "No tasks in this sprint yet". [auto]
13. A tab left open shows the numbers as they were when it opened, and opening the Burndown again shows the current ones. No live refresh. [auto]
14. Only the owner can read a burndown; this follows the sign-in rule for the whole Tasks section. [human: intent §5]
15. Days for the chart are Singapore days, not UTC days. [human: intent §5]

## Out of Scope

- Choosing another unit than points, such as hours or task count
- A velocity chart, a cumulative flow chart or any other chart
- Showing the burndown of several sprints at once, or comparing sprints
- A history of scope changes during the sprint
- Downloading, printing or sharing the chart
- Showing the burndown on the Overview
- Any chart library other than the owner-approved one [human: intent §4]

## Deferred

- Showing added or removed scope as its own mark on the chart, deferred until the owner asks for scope-change history
- Weekend or holiday days excluded from the ideal line, deferred because the intent asks for one point per day
