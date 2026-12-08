# Track Time On A Task

```gherkin
Feature: Track time on a task
  As the site owner
  I want to start and stop a timer on a task and add time by hand
  So that I know how long a task took

  Scenario: Owner times a task with the timer
    Given the owner has opened the task "Renew passport" in the Tasks section
    And the task shows "Time spent: 0 min"
    When the owner chooses "Start timer"
    Then the task should show that a timer is running
    When the owner chooses "Stop timer" 25 minutes later
    Then the task should show "Time spent: 25 min"
    And the task should list one time entry of 25 min with today's date
    And after reloading the page the task should still show "Time spent: 25 min"

  Scenario: A running timer survives a reload and is not started twice
    Given the owner has started the timer on the task "Renew passport"
    When the owner reloads the page and opens the task again
    Then the task should still show that a timer is running, with the time since it started
    And the task should offer "Stop timer" and not "Start timer"
    When the owner has the same task open in a second tab and chooses "Start timer" there
    Then the owner should see "A timer is already running on this task."
    And the task should still hold only one running timer

  Scenario: Owner adds time by hand
    Given the task "Renew passport" shows "Time spent: 25 min"
    When the owner adds 90 minutes for 8 December 2026
    Then the task should show "Time spent: 1 h 55 min"
    And the task should list the entry "1 h 30 min" dated 8 Dec 2026
    And after reloading the page the task should still show "Time spent: 1 h 55 min"

  Scenario Outline: Owner enters time that is not accepted
    Given the task "Renew passport" shows "Time spent: 25 min"
    When the owner adds "<minutes>" minutes for "<date>"
    Then the owner should see "<message>"
    And the task should still show "Time spent: 25 min"
    And the form should still hold what the owner typed

    Examples:
      | minutes     | date             | message                                              |
      | (nothing)   | 8 December 2026  | Enter the minutes spent.                             |
      | 0           | 8 December 2026  | Enter at least 1 minute.                             |
      | 1.5         | 8 December 2026  | Enter whole minutes.                                 |
      | 1441        | 8 December 2026  | One entry can be at most 1440 minutes (24 hours).    |
      | 30          | 9 December 2026  | The date cannot be in the future.                    |

  Scenario: Owner deletes a time entry after confirming
    Given the task "Renew passport" has the entries "25 min" and "1 h 30 min"
    When the owner chooses to delete the entry "25 min"
    Then the owner should be asked to confirm
    When the owner cancels
    Then the task should still list both entries and show "Time spent: 1 h 55 min"
    When the owner chooses to delete the entry "25 min" again and confirms
    Then the task should list only "1 h 30 min" and show "Time spent: 1 h 30 min"

  Scenario: Owner's time fails to save
    Given the task "Renew passport" shows "Time spent: 25 min"
    And the owner has typed 90 minutes for 8 December 2026
    When saving the time fails
    Then the owner should see a message that the time was not saved
    And the form should still hold 90 minutes and 8 December 2026
    And the task should still show "Time spent: 25 min"

  Scenario: Deleting a task takes its time with it
    Given the task "Renew passport" has the entries "25 min" and "1 h 30 min" and a running timer
    When the owner deletes the task "Renew passport" and confirms
    Then the task, both entries and the timer should be gone after a reload

  Scenario: Nobody but the owner can see or change a task's time
    Given a visitor who is not signed in, and a user signed in with another Google account
    When either of them tries to read, start or stop the timer, or add, read or delete a time entry on a task
    Then each request should be refused
    And no time entry, total or running timer should be shown to them
    And no public page, feed or sitemap should contain the total "Time spent: 25 min" or the title "Renew passport"
```

## Assumptions

1. Time sits in the task's detail view, below the notes. The view shows the total, "Start timer" or "Stop timer", a form for minutes and a date, and the list of entries, newest first. The board card shows the total only when it is more than zero. [auto]
2. The total is the sum of stopped and hand-added entries, shown as whole minutes, or hours and minutes from 60 on ("1 h 55 min"). A running timer is shown beside the total with the time since it started and is added to the total when it stops. [auto]
3. A stopped timer becomes an entry dated by the Singapore day it was started and lasting the whole minutes between start and stop, rounded down. A stop under one minute after the start saves an entry of "Less than 1 min", which counts as zero in the total. [auto]
4. A task has at most one running timer, kept on the server so that a reload, another tab or another device sees it. Starting a second one is refused with "A timer is already running on this task." Timers on different tasks may run at the same time. [auto]
5. A running timer is never stopped or dropped by the site: not by a reload, by moving the task to another column, by finishing it or by leaving the panel. Only the owner's "Stop timer" or a confirmed delete ends it. [human: intent §5]
6. A hand-added entry is 1 to 1440 whole minutes with a date that is today or earlier, counted as a Singapore day. The date field starts at today. The same minutes and date may be added twice. [auto]
7. Entries cannot be edited. A wrong entry is deleted, after the same confirmation used for a task, and added again. [auto]
8. A task holds at most 500 entries; the 501st is refused with "A task can hold at most 500 time entries." [auto]
9. Each start, stop, add and delete is saved at once. A refused or failed one keeps what the owner typed, shows its message beside the form and changes nothing stored. Start and Stop are off while the request is made, so a double tap makes one start and one entry. [human: intent §5]
10. Only the verified owner account may read, start, stop, add or delete time, and the server refuses every other request, including one sent without the panel. No time is on a public page, in Publish or in the "not live" list, and none is sent to any outside service. [human: intent §5]
11. The earlier task slices provide the detail view, the confirm dialog and the deletion of a task; this slice adds time and a running timer to that deletion. A repeated copy of a routine task carries no time, which the recurring-task slice settles. [human: intent §2.4]
12. Categories with no further scenario. Duplicates: allowed (assumption 6). State conflicts: stopping or deleting an entry that another tab already removed is refused like any failed save. Navigation: a refresh with a half-typed form loses it, as the panel's other forms do, while the timer is kept. Offline: the owner is online to use the panel, and a start or stop that cannot be saved shows the failure message. Presentation: long task titles wrap, the entry list scrolls inside the detail view, and the form is checked in the light and the dark theme at 1280 px and 375 px using only the panel's tokens. Two tabs: the one-timer rule is the only case that matters; elsewhere the last save wins. [auto]

## Out of Scope

- Editing an entry's minutes or date
- Pausing a timer, or a timer that stops by itself
- Notes or labels on an entry, and billable rates or money
- Time reports, charts, or totals per column, tag or sprint
- Estimates compared with time spent
- Showing time on the Overview or in a reminder

## Deferred

- Time in Ask answers: not sent anywhere, since the intent lists time among the fields that are never sent
- Leaving time off a repeated copy of a routine task: deferred to the recurring-task slice
