# Record Monthly Spending

```gherkin
Feature: Record a month's total for each credit card and for cash
  As the site owner
  I want to type one spending total per month for each card and for cash
  So that I can keep a record of what each of them spent without a spreadsheet

  Scenario: Owner records a month's totals and sees the months that are still empty
    Given the owner is signed in and the Subscriptions section lists the card "Visa Everyday" in SGD and cash
    And nothing is recorded for "June 2026"
    When the owner chooses the month "June 2026"
    Then "Visa Everyday" should show "Not recorded"
    And Cash should show "Not recorded"
    When the owner records "Visa Everyday" as 1,250.40 and saves
    Then "Visa Everyday" should show 1,250.40 for "June 2026"
    And Cash should still show "Not recorded"
    And the amount should still be there after the owner reloads the page

  Scenario: Owner changes a recorded amount later
    Given "Visa Everyday" is recorded as 1,250.40 for "June 2026"
    When the owner changes it to 980.00 and saves
    Then "Visa Everyday" should show 980.00 for "June 2026"
    And the old amount should no longer be shown
    And the new amount should still be there after the owner reloads the page

  Scenario Outline: Owner types an amount the section cannot hold
    Given the owner is signed in and has chosen the month "June 2026"
    And "Visa Everyday" is recorded as 1,250.40
    When the owner types "<amount>" for "Visa Everyday" and saves
    Then the owner should see a message that the amount is not valid
    And "Visa Everyday" should still show 1,250.40
    And what the owner typed should stay in the field

    Examples:
      | amount         |
      | -5             |
      | abc            |
      | 12.345         |
      | 1,000,000,000.01   |

  Scenario: Saving fails and the owner keeps what was typed
    Given the owner is signed in and has chosen the month "June 2026"
    And the amounts cannot be saved right now
    When the owner types 400.00 for Cash and saves
    Then the owner should see "The amount could not be saved."
    And 400.00 should stay in the Cash field
    And Cash should not show 400.00 as recorded

  Scenario: Deleting a card removes only that card's amounts
    Given "Visa Everyday" is recorded as 1,250.40 for "June 2026"
    And "Amex Travel" is recorded as 300.00 for "June 2026"
    And Cash is recorded as 75.00 for "June 2026"
    When the owner deletes "Visa Everyday" and confirms
    Then "Visa Everyday" and its amounts should be gone
    And "Amex Travel" should still show 300.00 for "June 2026"
    And Cash should still show 75.00 for "June 2026"

  Scenario: Someone who is not the owner cannot read or record amounts
    Given a visitor who is signed out, or signed in with another Google account
    When they ask for a month's spending amounts or try to record one
    Then the request should be refused
    And no amount should be returned or saved

  Scenario: Recorded amounts appear nowhere public or in the owner's other lists
    Given "Visa Everyday" is recorded as 1,250.40 for "June 2026"
    When the owner presses Publish
    Then no public page, feed or sitemap should show the card or any amount
    And the Not live list should not mention the amounts
    And global search and Ask should not find the card or any amount

  Scenario: Recording spending works on a phone in both themes
    Given the owner opens the Subscriptions section on a screen 375 pixels wide
    When the owner opens the monthly spending area in the light theme and then in the dark theme
    Then the month choice, every card, Cash and every amount field should be readable and usable
    And the page should not scroll sideways
```

## Assumptions

1. The monthly spending area sits in the Subscriptions section, below the cards area, with one row per card and one for Cash; it opens on the current Singapore month. [human: intent §8]
2. One total is kept per card (or Cash) and month; saving an amount for a month that already has one replaces it, and no earlier values are kept. [auto]
3. An amount is a number from 0 to 1,000,000,000 with at most two decimals. Commas and surrounding spaces typed by the owner are ignored; anything else (negative, text, a third decimal, over the limit) is refused by the server with a message, and the field keeps what was typed. [human: intent §5]
4. A recorded 0 is a recorded amount and reads "0.00". "Not recorded" is shown only for a month with no saved amount, which counts as 0 wherever totals are later worked out. [human: intent §2.4]
5. Each row shows its amount in the card's own currency, and Cash in the income's currency (SGD when no income is set). The currency of a card is never changed here. [human: intent §8]
6. The month is chosen with a month picker that offers any month from January 2000 to December 2100; a month outside that is not selectable. [auto]
7. Spending is one total per month only: no categories, notes, dates within the month or individual transactions. [human: intent §2.4]
8. A card renamed after amounts were recorded keeps its amounts; deleting a card removes that card's amounts only after the existing confirmation of the cards area, and Cash's amounts are never removed. [human: intent §5]
9. Changing the chosen month while a typed amount is unsaved discards that typed amount; nothing is saved without pressing save. [auto]
10. Two tabs saving the same card and month: the last save wins, as in the other lists of the panel. [auto]
11. This slice shows no chart, no total across cards and no Left over figure; those belong to the later chart slices. [auto]

## Out of Scope

- The monthly pie and the yearly bar chart
- Totals across cards, income comparison and the Left over figure
- Individual transactions, categories, merchants, receipts and statement import
- Changing a card's currency
- Saved versions or an undo of an amount
- Spending reminders, limits or alerts
- Managing amounts through the Overview assistant
- Copying a month's amounts into the next month

## Deferred

- Bulk entry of a whole year at once, deferred until typing one month at a time proves too slow
- Exporting the recorded amounts, deferred until the owner asks for a file
