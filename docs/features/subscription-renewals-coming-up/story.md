# Subscription Renewals Coming Up

```gherkin
Feature: See each subscription's next renewal and which ones are coming up soon
  As the site owner
  I want every subscription to show its next renewal date, with a mark on the ones renewing within the next 7 days
  So that no renewal is a surprise, even when a month is shorter than the renewal day

  Scenario Outline: Owner sees a subscription renewing today or within 7 days marked as coming up soon
    Given the owner is signed in to the admin panel
    And today in Singapore is 10 June 2026
    And the owner has a monthly subscription named "Netflix" with renewal day <day>
    When the owner opens "Subscriptions"
    Then "Netflix" should show "Renews <date>"
    And "Netflix" should show the mark "Coming up soon"

    Examples:
      | day | date        |
      | 10  | 10 Jun 2026 |
      | 13  | 13 Jun 2026 |
      | 17  | 17 Jun 2026 |

  Scenario: Owner sees a subscription renewing in 8 days without the mark
    Given the owner is signed in to the admin panel
    And today in Singapore is 10 June 2026
    And the owner has a monthly subscription named "Netflix" with renewal day 18
    When the owner opens "Subscriptions"
    Then "Netflix" should show "Renews 18 Jun 2026"
    And "Netflix" should not show the mark "Coming up soon"

  Scenario: Owner sees a monthly renewal that already passed this month on the next month
    Given the owner is signed in to the admin panel
    And today in Singapore is 10 June 2026
    And the owner has a monthly subscription named "Spotify" with renewal day 5
    When the owner opens "Subscriptions"
    Then "Spotify" should show "Renews 5 Jul 2026"
    And "Spotify" should not show the mark "Coming up soon"

  Scenario Outline: Owner sees a monthly renewal day that the month does not have fall on its last day
    Given the owner is signed in to the admin panel
    And today in Singapore is <today>
    And the owner has a monthly subscription named "Gym" with renewal day 31
    When the owner opens "Subscriptions"
    Then "Gym" should show "Renews <date>"

    Examples:
      | today       | date        |
      | 20 Apr 2027 | 30 Apr 2027 |
      | 20 Feb 2027 | 28 Feb 2027 |
      | 20 Feb 2028 | 29 Feb 2028 |

  Scenario Outline: Owner sees a yearly renewal on 29 February fall on the last day of February in a year without one
    Given the owner is signed in to the admin panel
    And today in Singapore is <today>
    And the owner has a yearly subscription named "Insurance" renewing on 29 February
    When the owner opens "Subscriptions"
    Then "Insurance" should show "Renews <date>"

    Examples:
      | today       | date        |
      | 1 Feb 2027  | 28 Feb 2027 |
      | 1 Mar 2027  | 29 Feb 2028 |

  Scenario: Owner sees the renewal by the Singapore day, not the day elsewhere
    Given the owner is signed in to the admin panel
    And it is 10 June 2026 in Singapore and still 9 June 2026 in UTC
    And the owner has a monthly subscription named "Netflix" with renewal day 10
    When the owner opens "Subscriptions"
    Then "Netflix" should show "Renews 10 Jun 2026"
    And "Netflix" should show the mark "Coming up soon"

  Scenario: Owner sees renewals and the mark on a phone in the dark theme
    Given the owner is signed in to the admin panel on a phone 375 pixels wide
    And the dark theme is on
    And the owner has a subscription renewing in 3 days
    When the owner opens "Subscriptions"
    Then the subscription should show its renewal date and the words "Coming up soon"
    And the Subscriptions section should need no sideways scrolling
```

## Assumptions

1. A subscription's next renewal is the first date on or after today, in Singapore days, that matches its renewal day (monthly) or its day and month (yearly). A renewal falling today counts as today, not as next month or next year. [auto]
2. "Coming up soon" covers a renewal today and the 7 days after it, so a renewal in 7 days is marked and one in 8 days is not. [human: intent §2.4]
3. A renewal day that a month does not have falls on that month's last day: 30 and 31 in a short month, and 29 February on 28 February in a year without one. [human: intent §2.4]
4. Today comes from the server's clock, turned into a Singapore day the way the task board does it; the board's own rule for a page left open past midnight applies: the dates stay until the section is reloaded. [auto]
5. The next renewal shows as "Renews" followed by the day, a three-letter month and the year, for example "Renews 17 Jun 2026", in each row beside the details the owner already sees. [auto]
6. The mark is the words "Coming up soon" in the row, so the status never rests on colour alone; the list order stays as the first slice set it, by name. [auto]
7. If the section cannot read the server's clock, it shows no next renewal and no mark, rather than a guess, and keeps the list. [auto]
8. The dates are worked out in the browser each time the section loads and are never stored; nothing is added to the subscription itself. [auto]
9. Nothing here is published, sent to an outside service, shown in the Overview cards, or on any public page; the mark does not add a count to the menu. [human: intent §3, §5]
10. The section works at 375 pixels with no sideways scrolling, in both themes, using only the site's colour tokens. [human: intent §5]
11. Taxonomy sweep. Empty and zero: with no subscriptions listed there is no row, so no renewal and no mark; the empty state is the first slice's and this slice adds nothing to it. Boundaries and precision: the 7-day edge (today, day 7 marked, day 8 not), month ends and 29 February are the outline scenarios. Invalid input: this slice has no input; a stored renewal day is already checked by the first slice, so nothing new to reject. Duplicates: two subscriptions may share a name and each shows its own renewal and mark; N/A, the rule works on one row at a time. State conflicts: a subscription changed or deleted in another tab shows its new dates after the section reloads, and this slice adds no write, so nothing can conflict. Persistence failure: the section's own "could not be loaded" answer applies and the clock failure is Assumption 7. Navigation and interruption: the dates are worked out again each time the section loads and are never stored, so a reload or a return to the section shows them afresh (Assumptions 4 and 8). Offline and time: the Singapore day, the UTC edge and the month and leap-year ends are scenarios; an unreadable clock is Assumption 7. Presentation: the phone, dark-theme scenario and Assumption 10. Multi-actor and permissions: N/A, the dates add no route and no data and sit in the owner-only section the first slice already guards. [auto]

## Out of Scope

- Monthly totals per currency
- Renewal reminders in the daily notification
- Adding, changing or deleting a subscription through the Overview assistant
- Sorting or filtering the list by renewal date
- A "coming up soon" card on the Overview
- Past renewals, history of charges and billing periods other than monthly and yearly

## Deferred

- The reminder sent 3 days before and on the day is in `subscription-renewal-reminders`, which reuses this slice's next-renewal rule so the screen and the notification cannot disagree.
- Sorting by next renewal — deferred until the owner asks, because the list is a few dozen rows at most.
