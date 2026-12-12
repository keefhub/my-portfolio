# Subscription Renewal Reminders

```gherkin
Feature: Be told about subscription renewals in the daily notification
  As the site owner
  I want the 8am daily notification to name the subscriptions that renew in 3 days and today
  So that no renewal is a surprise

  Scenario: Owner is told 3 days before a subscription renews
    Given reminders are on in the owner's browser
    And the owner has a subscription "Netflix" that renews on 15 March
    And today in Singapore is 12 March
    When the daily reminder runs
    Then the owner's browser should receive one notification that names "Netflix" as renewing in 3 days
    And the scheduler's reply should name no subscription and give no date

  Scenario: Owner is told on the day a subscription renews
    Given reminders are on in the owner's browser
    And the owner has a subscription "Netflix" that renews on 15 March
    And today in Singapore is 15 March
    When the daily reminder runs
    Then the owner's browser should receive one notification that names "Netflix" as renewing today

  Scenario Outline: Owner is not told about a subscription on any other day
    Given reminders are on in the owner's browser
    And the owner has a subscription "Netflix" that renews on 15 March
    And no task is overdue or due today
    And today in Singapore is <day>
    When the daily reminder runs
    Then no notification should be sent
    Examples:
      | day      |
      | 7 March  |
      | 11 March |
      | 13 March |
      | 14 March |
      | 16 March |

  Scenario: Owner is told about renewals on a day with no due tasks
    Given reminders are on in the owner's browser
    And no task is overdue or due today
    And the owner has a subscription "Gym" that renews in 3 days
    When the daily reminder runs
    Then the owner's browser should receive one notification that names "Gym"
    And it should not mention any task

  Scenario: Owner gets one notification when tasks and renewals fall on the same day
    Given reminders are on in the owner's browser
    And one task is overdue
    And the owner has a subscription "Gym" that renews today
    And the owner has a subscription "Netflix" that renews in 3 days
    When the daily reminder runs
    Then the owner's browser should receive exactly one notification
    And it should mention the task, "Gym" and "Netflix"

  Scenario: Owner is not notified twice on the same Singapore day
    Given reminders are on in the owner's browser
    And the owner has a subscription "Gym" that renews today
    And the daily reminder has already run today in Singapore
    When the daily reminder runs again the same Singapore day
    Then no second notification should be sent

  Scenario: Owner is told about a monthly plan whose day does not exist in a short month
    Given reminders are on in the owner's browser
    And the owner has a monthly subscription "Cloud storage" that renews on day 31
    And today in Singapore is 27 April
    When the daily reminder runs
    Then the owner's browser should receive one notification that names "Cloud storage" as renewing in 3 days
```

## Assumptions

1. A subscription is named when its next renewal date, worked out by the same rule that marks renewals as coming up soon on the Subscriptions screen, is exactly 3 Singapore days or 0 Singapore days after today. [auto]
2. The notification's text names each subscription and says whether it renews in 3 days or today; it carries no price or currency. [auto]
3. Tasks and renewals share one notification; when both exist the task lines come first and the renewal lines follow. [auto]
4. The scheduler's reply stays one word and never names a subscription, a task or a date, as it does today. [auto]
5. The one-notification-per-Singapore-day guard is the existing one and counts a day with renewals only the same as a day with tasks. [human: intent §2.4]
6. If the subscriptions cannot be read when the reminder runs, the task part of the notification is still sent and no renewal is named. [auto]
7. A subscription that is deleted before the reminder runs is not named; nothing about it is remembered. [auto]
8. Reminders stay off until the owner has turned them on and the three existing reminder settings are set; this slice adds no setting, so with reminders off no renewal is notified. [human: intent §5]
9. When several subscriptions qualify on the same day, all are named; the number is not capped. [auto]
10. Only a browser that already has reminders on receives renewal lines; no email or text message is sent. [human: intent §3]
11. Whether a real phone shows the notification is a human check (intent §7). [human: intent §7]
12. Taxonomy sweep, the categories not asserted by a scenario above. [auto]
    - 2 Boundaries: covered by the outline (7, 11, 13, 14 and 16 March around the 3-day and same-day edges) and the day-31 scenario; a subscription renewing in 1, 2 or 4 or more days is never named.
    - 3 Invalid input: N/A, the daily route takes no body or query from the owner, and a subscription with an unreadable date is left out of the notification (as in Assumption 6) without failing the task part.
    - 4 Duplicates: two subscriptions with the same name that both qualify are both named, as in Assumption 9; the same subscription is never named twice in one notification.
    - 5 Concurrent or changed state: a subscription added, changed or deleted before the run is judged by what is stored when the run reads it; a subscription deleted before the run is not named (Assumption 7); a second run the same Singapore day is the guard scenario.
    - 7 Navigation and interruption: N/A, the reminder is started by the scheduler and has no screen to leave; a run that fails part-way sends nothing twice because of the same-day guard.
    - 9 Presentation: the notification text lists the task lines first and the renewal lines after (Assumption 3); each renewal line is one short line of the subscription's name and "in 3 days" or "today", with no price or currency (Assumption 2); the text is plain text, so a name with markup characters is shown as typed.
    - 10 Multi-actor and permissions: N/A as a new rule, the daily route accepts only the request that carries the scheduler's secret and never the owner's sign-in, so an unauthenticated or non-owner call sends nothing and reveals nothing; this slice adds no route and no setting (Assumption 8).

## Out of Scope

- A reminder on days other than 3 days before and the renewal day
- Choosing how many days ahead to be reminded, or turning renewal reminders off separately from task reminders
- A second notification, a second scheduler or a new setting
- Email or text reminders
- Naming a price, a currency or a total in the notification
- A snooze or a "mark as paid" action

## Deferred

- A "renewed" confirmation or a history of past reminders, deferred because the intent keeps no charge history
- A reminder for a subscription whose renewal date was missed because reminders were off that day, deferred because the intent names only two reminder days
