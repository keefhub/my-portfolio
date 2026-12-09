# Send The Daily Task Reminder

```gherkin
Feature: Get one reminder at 08:00 Singapore time
  As the site owner
  I want one browser notification each morning when a task is overdue or due that day
  So that I do not miss work that needs me

  Scenario: Owner receives one reminder listing what is overdue or due today
    Given it is 08:00 on 9 December 2026 in Singapore
    And reminders are on in the owner's browser
    And the owner has the task "Renew domain" due 8 December 2026 and the task "Pay hosting" due 9 December 2026
    And the owner has the task "Plan trip" due 12 December 2026
    When the daily reminder runs
    Then the owner's browser should receive one notification
    And the notification should list "Renew domain" with its due date and "Pay hosting" with its due date
    And the notification should not list "Plan trip"
    And the notification should link to the Tasks board
    And the notification should show nothing else of any task

  Scenario: Nothing is sent when no task is overdue or due today
    Given it is 08:00 on 9 December 2026 in Singapore
    And reminders are on in the owner's browser
    And the only tasks are "Plan trip" due 12 December 2026, "Read a book" with no due date, and "Renew domain" due 8 December 2026 sitting in the "Done" column
    When the daily reminder runs
    Then the owner's browser should receive no notification

  Scenario: A second run on the same Singapore day sends nothing
    Given the daily reminder has already sent a notification on 9 December 2026 in Singapore
    When the daily reminder runs again on 9 December 2026 in Singapore
    Then the owner's browser should receive no second notification

  Scenario Outline: The reminder route refuses a request that is not Vercel's scheduler
    Given the owner has the task "Renew domain" overdue and reminders are on in the owner's browser
    When a request reaches the daily reminder address <request>
    Then the site should refuse the request
    And no notification should be sent
    And the reply should show no task title or due date

    Examples:
      | request                                        |
      | with no secret                                 |
      | with a wrong secret                            |
      | from the owner's signed-in panel and no secret |
      | from a visitor with no sign-in                 |

  Scenario: A long list of due tasks is shortened in the notification
    Given reminders are on in the owner's browser
    And 8 unfinished tasks are overdue or due today
    When the daily reminder runs
    Then the notification should list 5 task titles with their due dates
    And the notification should say that 3 more are due

  Scenario: A browser the push service no longer knows is removed and the others still get the reminder
    Given reminders are on in two of the owner's browsers
    And the browser makers' push service reports that one of them no longer exists
    And a task is overdue
    When the daily reminder runs
    Then the other browser should receive the notification
    And the browser that no longer exists should no longer have reminders on

  Scenario: Reminders stay off when the site has no reminder key or secret set
    Given the site has no reminder key or no reminder secret set
    And a task is overdue and reminders are on in the owner's browser
    When the daily reminder runs
    Then no notification should be sent
    And the Tasks section should still open and work as before
```

## Assumptions

1. The daily reminder is the only trigger. Vercel's scheduler calls it once a day at 00:00 UTC, which is 08:00 in Singapore, and the free plan allows that one job. A request is accepted only when it carries the reminder secret; the owner's sign-in does not open it, and a refused request returns no task data. [human: intent §4, §5]
2. A task counts when it has a due date on or before today's Singapore date and is not finished (not in the column marked as done). Overdue and due-today tasks are listed together, and a finished task is never named. This uses the Singapore day rule from `show-overdue-tasks`. [human: intent §2.4]
3. The reminder is one notification per browser the owner turned reminders on in, and none for any other browser. The notification holds up to 5 task titles with their due dates, a line giving how many more are due, and one link to the board, and nothing else of a task. [auto]
4. The last Singapore day a reminder went out is stored. The day is recorded before sending starts, so a retry, a manual call or two overlapping runs on the same Singapore day send nothing more. A day with nothing due records nothing, so a task added later that morning is picked up only the next day. [auto]
5. A send that fails for a reason other than "no longer exists" is not retried that day, so no day ever gets a second reminder. The failure is not shown to the owner, and nothing logs a title or a secret. [auto]
6. A browser the push service reports as gone (404 or 410) loses its reminders entry; a browser that fails for any other reason keeps it. One browser failing never stops the others. [auto]
7. Task titles are shown as saved, cut at a length that fits a notification; a title with markdown or HTML characters is shown as plain text. [auto]
8. With the reminder key or the reminder secret unset, reminders are off: the route answers without sending, and nothing else changes. The values are set by the owner in Vercel and never appear in the repo, a page or a log. [human: intent §4, §5]
9. Tests use a stand-in push service and per-run values, so no real notification is sent. [auto]
10. Edge-case sweep, closed. Empty state: scenario 2, no browser on is the same as nothing to send. Invalid input: N/A, the route reads no body and trusts no input. Duplicates: scenarios 3 and 6. Persistence failure: assumptions 4 and 5. Navigation and interruption: N/A, no page is involved. Offline and time: scenario 1 and the Singapore day in assumption 2; a due date is a calendar date, so no time of day is compared. Presentation and scale: scenario 5 and assumption 7; the wording is plain, short, and does not rely on colour. Multi-actor: scenario 4; the one owner is the only recipient and only Vercel's scheduler can start a run. [auto]
11. No public page, feed or sitemap changes, and no reminder code loads on a public page. [human: intent §5]

## Out of Scope

- Any reminder schedule other than the one daily 08:00 Singapore run
- Email or text-message reminders, and push on an iPhone
- A "send a test reminder" or "remind me now" button
- Choosing what the notification says, or snoozing or marking a task from it
- Reminders for a task due on a later day, or a weekly summary
- A list of past reminders or a record of what each one held

## Deferred

- Retrying a failed send later the same day, deferred because the intent allows at most one reminder a day
- Showing the owner that a reminder failed, deferred until the owner asks to see it
