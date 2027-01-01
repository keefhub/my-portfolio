# Record Friend Repayments

```gherkin
Feature: Record friend repayments
  As the site owner
  I want to record each repayment a friend makes against a card or Cash and a month
  So that I can see who paid me back what, kept apart from the bill I entered

  Scenario: Owner adds a repayment and sees it listed for the month
    Given the owner is signed in and the card "Visa Everyday" (SGD) is recorded as 300.00 for "Jun 2026"
    And "Jun 2026" is chosen and the list shows "No repayments recorded for this month."
    When the owner types "Ben, dinner" as the note and "80" as the amount, chooses "Visa Everyday" and presses "Add repayment"
    Then the list shows "Ben, dinner", "Visa Everyday" and "SGD 80.00"
    And "Visa Everyday" still shows "SGD 300.00" as its bill
    And the status "Repayment saved" is shown

  Scenario: Owner changes a repayment and the change survives a reload
    Given "Ben, dinner" is recorded as 80.00 on "Visa Everyday" for "Jun 2026"
    When the owner changes it to the note "Ben, dinner and taxi", the amount "95.50" and the source "Cash" and saves
    Then the list shows "Ben, dinner and taxi", "Cash" and "SGD 95.50" and no longer shows "80.00"
    And after a reload with "Jun 2026" chosen the list still shows the same
    And "Visa Everyday" still shows "SGD 300.00" as its bill

  Scenario: Owner deletes a repayment after confirming
    Given "Ben, dinner" is recorded as 80.00 on "Visa Everyday" for "Jun 2026"
    When the owner presses "Delete" on it and confirms
    Then "Ben, dinner" is gone from the list, also after a reload
    And "Visa Everyday" still shows "SGD 300.00" as its bill

  Scenario Outline: Owner is refused a repayment that cannot be kept
    Given "Jun 2026" is chosen
    When the owner types "<note>" as the note and "<amount>" as the amount and presses "Add repayment"
    Then the text "<problem>" is shown and the typed note and amount stay in their fields
    And the list shows no new repayment

    Examples:
      | note         | amount        | problem                                                                       |
      | Ben, dinner  | 0             | The amount is not valid. Use a number above 0 up to 1,000,000,000 with at most two decimals. |
      | Ben, dinner  | -5            | The amount is not valid. Use a number above 0 up to 1,000,000,000 with at most two decimals. |
      | Ben, dinner  | 10.123        | The amount is not valid. Use a number above 0 up to 1,000,000,000 with at most two decimals. |
      | Ben, dinner  | 1000000000.01 | The amount is not valid. Use a number above 0 up to 1,000,000,000 with at most two decimals. |
      |              | 20            | The note is required. Use 1 to 100 characters.                                |
      | a 101-letter note | 20       | The note is required. Use 1 to 100 characters.                                |

  Scenario: Repayment cannot be saved and the owner keeps what was typed
    Given "Jun 2026" is chosen and repayments cannot be saved
    When the owner types "Ben, dinner" and "80", chooses "Visa Everyday" and presses "Add repayment"
    Then the alert "The repayment could not be saved." is shown
    And "Ben, dinner" and "80" stay in their fields and the list does not show it as recorded

  Scenario: Deleting a card removes only that card's repayments
    Given "Ben, dinner" is recorded on "Visa Everyday" and "Mia, tickets" on "Amex Travel" for "Jun 2026"
    When the owner deletes the card "Visa Everyday" and confirms
    Then "Ben, dinner" is gone from the list, also after a reload
    And "Mia, tickets" is still listed with its amount

  Scenario Outline: Nobody but the owner can read or change a repayment
    Given a repayment "Ben, dinner" is recorded as 80.00 on "Visa Everyday" for "Jun 2026"
    When a signed-out visitor or a signed-in person who is not the owner tries to <action>
    Then they are refused and receive no note, amount, card or month
    And the recorded repayment is exactly as it was

    Examples:
      | action                                 |
      | read the repayments                    |
      | add a repayment                        |
      | change "Ben, dinner" to 10.00          |
      | delete "Ben, dinner"                   |

  Scenario: Repayments stay out of every other place
    Given a repayment "Ben, dinner" is recorded as 80.00 on "Visa Everyday" for "Jun 2026"
    When the owner uses the global search for "Ben", asks a question in Ask, looks at the menu counts and the Overview, and tells the Overview assistant "list my repayments" and "delete the repayment Ben, dinner"
    Then the search, the answer, the counts and the Overview show nothing of the repayment
    And the assistant says it cannot help with repayments and proposes no change
    And "Ben, dinner" is still recorded
    And no public page, the blog feed or the sitemap shows anything about repayments
```

## Assumptions

1. A repayment is one note, one amount, one source (a spending card or Cash) and one month, and nothing else. [human: intent §2.4]
2. The note is required, trimmed, 1 to 100 characters, as long as a card name. [auto]
3. The amount is above 0, up to 1,000,000,000, at most two decimals; a zero is refused because a repayment of nothing is no repayment. [human: intent §8]
4. Cash is allowed as the source, listed first as it is for monthly amounts. [human: intent §8]
5. A repayment has no currency of its own: it shows in its card's currency, and Cash in the income's currency (SGD with no income), as monthly amounts do. [auto]
6. The list shows the repayments of the chosen month in the spending area, the form opens on that month and the source, and repayments are listed in the order they were added. [auto]
7. Deleting a repayment asks the owner to confirm first, like other deletes in the panel. [auto]
8. A failed read of repayments shows "The repayments could not be loaded." and no row, while the rest of the section keeps working; a failed save or delete keeps the typed values and shows a message, never an empty list that looks like "none". [auto]
9. Pressing "Add repayment" twice quickly adds one repayment; a repayment is saved only after the owner presses the button, and a reload loses unsaved typing. [auto]
10. Two tabs: the last save wins, with no merge, as for the other spending data. [auto]
11. Repayments are not published, not tracked by Publish, not in global search, Ask, the menu counts or the Overview, never sent to an outside service and never read or written by the Overview assistant. [human: intent §5]
12. This slice only records and lists. It never writes or changes a bill, and the pie, the bars, the monthly totals and the spend pie by tag are untouched here; their change is the next slice. [human: intent §5]
13. A repayment cannot be dated outside January 2000 to December 2100, the same range as monthly amounts. [auto]

14. Sweep of the remaining categories. Presentation: the list and form are checked on a phone (375 px) and in dark mode by the owner, which the intent lists as a human-only item; N/A as a scenario because it is a look, not behaviour. Navigation: choosing another month shows that month's repayments, and a reload keeps the chosen data (covered by the change scenario); N/A beyond that, since the list sits inside the existing spending area and adds no page or link. Time and offline: N/A — the owner is on a single screen with no schedule, and a lost connection is the "could not be saved" scenario. Scale: N/A — one owner, a few repayments a month, so no paging. [auto]

## Out of Scope

- Drawing the card's month lower in the monthly budget pie or the yearly spending bars
- Tracking money a friend still owes, reminders or "mark as returned"
- A friend list, contacts or splitting a bill between friends
- Overview assistant support for repayments
- Any change to the subscriptions' monthly totals or the spend pie by tag
- Anything on the public site, feed or sitemap
- Saved versions of a repayment

## Deferred

- Showing a total of the month's repayments per card — deferred until the charts slice shows the effect
- Moving a repayment to a card of another currency with a conversion — never converted; refused by design
