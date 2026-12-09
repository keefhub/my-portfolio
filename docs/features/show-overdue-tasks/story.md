# Show Overdue And Due Today Tasks

```gherkin
Feature: Show what is overdue and due today
  As the site owner
  I want a task whose due day has passed in Singapore time to show as overdue
  So that I see what I am late on

  Scenario: Owner sees a task due yesterday marked overdue
    Given it is 10:00 on 9 December 2026 in Singapore
    And the owner has a task "Renew domain" in "To do" with the due date 8 December 2026
    When the owner opens the Tasks section
    Then the task "Renew domain" should show the label "Overdue"
    And after the owner reloads the page the task should still show "Overdue"

  Scenario: A task due today is not overdue
    Given it is 10:00 on 9 December 2026 in Singapore
    And the owner has a task "Pay hosting" in "To do" with the due date 9 December 2026
    When the owner opens the Tasks section
    Then the task "Pay hosting" should show the label "Due today"
    And the task "Pay hosting" should not show the label "Overdue"

  Scenario: The overdue mark follows the Singapore day, not the UTC day
    Given it is 07:30 on 9 December 2026 in Singapore, which is still 8 December in UTC
    And the owner has a task "Send invoice" in "To do" with the due date 8 December 2026
    When the owner opens the Tasks section
    Then the task "Send invoice" should show the label "Overdue"

  Scenario: Moving an overdue task to Done removes the overdue mark
    Given the task "Renew domain" is past its due date and shows "Overdue"
    When the owner moves the task "Renew domain" to the "Done" column
    Then the task "Renew domain" should not show the label "Overdue"
    And the task "Renew domain" should not show the label "Due today"

  Scenario: A task with no due date is never overdue
    Given the owner has a task "Read a book" in "To do" with no due date
    When the owner opens the Tasks section
    Then the task "Read a book" should show no due label

  Scenario: Changing the due date to today removes the overdue mark
    Given the task "Renew domain" is past its due date and shows "Overdue"
    When the owner changes its due date to today and saves
    Then the task "Renew domain" should show the label "Due today"
    And the task "Renew domain" should not show the label "Overdue"

  Scenario: The overdue label reads on a phone in both themes
    Given the owner has a task "Renew domain" that is past its due date
    And the screen is 375 pixels wide
    When the owner opens the Tasks section in the light theme and then in the dark theme
    Then the task "Renew domain" should show the words "Overdue" in both themes
    And the board should not scroll sideways
```

## Assumptions

1. A task is overdue when it has a due date earlier than today's date in Singapore, and it is not finished. A task due today is "Due today", not overdue. [human: intent §2.4, §5]
2. A task is finished when it sits in the column marked as done by `mark-a-done-column`; that story has no spec yet, so this story relies only on that meaning. A finished task shows neither label, whatever its due date. [auto]
3. The label is worked out each time the board is shown from the task's due date, its column and the current Singapore date. Nothing about overdue is stored, so moving a task out of Done again can make it overdue again, and no new data or route is added. [auto]
4. A task with a due date today shows the neutral label "Due today", and an overdue task shows the label "Overdue". Both are words, so the state never depends on colour alone. [auto]
5. The Singapore day is the calendar date in the Asia/Singapore time zone. It is worked out in one shared place that later slices reuse (filters, the Overview card, the reminder and the burndown). The due date itself is a calendar date with no time of day. [auto]
6. A board left open past midnight in Singapore keeps its old labels until the owner reloads the page or reopens the section. [auto]
7. The slice adds no sign-in rule of its own: the Tasks section is already owner-only, and this slice reads nothing new and sends nothing anywhere. [auto]
8. Overdue tasks are not sorted ahead of the others and are not counted anywhere yet; the filter and the Overview card are separate slices. [auto]

## Out of Scope

- Filtering the board by overdue (`filter-the-board`)
- The "My tasks" card on the Overview (`overview-my-tasks-card`)
- Any reminder about overdue or due-today tasks (`send-the-daily-task-reminder`)
- Due times, time zones other than Singapore, or a setting to change the time zone
- Changing the order of tasks because they are overdue

## Deferred

- Refreshing the labels while the board stays open across midnight: deferred because a reload fixes it and the owner works at one screen at a time.
- A "Due tomorrow" or "Due this week" label: deferred until the Overview card needs it.
