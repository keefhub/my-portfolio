# Assistant Sets Income And Records Monthly Spending

```gherkin
Feature: The assistant sets the monthly income and records monthly spending
  As the site owner
  I want to type one sentence in the Overview assistant to set my income or record what a card or Cash spent in a month
  So that I keep my money tracking up to date without opening the Subscriptions section

  Scenario: Owner sets the monthly income and approves it
    Given the Subscriptions section shows a monthly income of SGD 4000
    When the owner asks the assistant to set the monthly income to 5000 SGD
    Then the assistant should show a proposal with the old income "SGD 4000" and the new income "SGD 5000"
    And nothing should be saved yet
    When the owner approves the proposal
    Then the Subscriptions section should show a monthly income of SGD 5000 after a reload

  Scenario: Owner sets the income without naming a currency
    Given no monthly income is set
    When the owner asks the assistant to set the monthly income to 5000
    Then the assistant should show a proposal with the new income "SGD 5000"
    And the currency "SGD" should be marked "Suggested"
    And the old income should read "Not set"

  Scenario: Owner records a month's spending for a card that already has an amount
    Given the card "Visa" has a recorded amount of SGD 300 for November 2026
    When the owner asks the assistant "Visa spent 420 in November"
    Then the assistant should show a spending proposal for "Visa", "November 2026", old amount "300" and new amount "420"
    When the owner approves the proposal
    Then the Subscriptions section should show 420 for "Visa" in November 2026 after a reload
    And the amount for "Visa" in every other month should be unchanged

  Scenario: Owner records spending without naming the month
    Given the card "Visa" has no recorded amount for the current Singapore month
    When the owner asks the assistant "Visa spent 420"
    Then the assistant should show a spending proposal for "Visa" with the current Singapore month marked "Suggested"
    And the old amount should read "None recorded"
    And the amount "420" should not be marked "Suggested"

  Scenario: Owner asks for an amount the section cannot hold
    When the owner asks the assistant to set the monthly income to 2000000000 SGD
    Then the assistant should show the proposal with the income marked as a problem
    And the owner should see why the amount cannot be saved
    And the proposal should have no way to approve it
    And no income should be saved

  Scenario: Owner names a card that matches no single card
    Given the cards "Visa" and "Amex" exist
    When the owner asks the assistant "Mastercard spent 90 in March"
    Then the assistant should ask one short question that names the cards "Visa" and "Amex" and "Cash"
    And the assistant should show no proposal and save nothing

  Scenario: Owner rejects a proposal
    Given the assistant shows a proposal to set the income or record a month's spending
    When the owner rejects the proposal
    Then nothing should be saved
    And the Subscriptions section should show the same income and amounts after a reload

  Scenario: No stored figure leaves the site while the owner works with income and spending
    Given the owner has an income, cards and recorded amounts stored
    When the owner asks the assistant to set the income or record a month's spending
    Then the request sent to the answer service should contain only the owner's typed words and the earlier turns of the open chat
    And it should contain no stored income, card name or recorded amount
    And the public site should show nothing about income or spending
```

## Assumptions

1. A spending proposal names one card or Cash, one month and one amount. A new amount replaces the month's value; the proposal shows the old value or "None recorded". [auto]
2. A spending amount or income of 0 up to 1,000,000,000 with at most two decimals can be approved; anything else (negative, too large, more than two decimals, not a number) is shown marked and cannot be approved, with the same wording the section's own forms give. [auto]
3. A month the owner names ("November") with no year means the most recent such month in Singapore time up to the current one; a month with no name uses the current Singapore month and is marked "Suggested". [auto]
4. When no currency is named for the income the assistant uses SGD and marks it "Suggested"; when the owner names a currency, it must be one of SGD, USD, EUR, GBP, MYR, AUD or JPY, and any other is shown marked and cannot be approved. [human: intent §2.4]
5. A spending amount is in the card's own currency. If the owner names a different currency for a card, the row is marked and cannot be approved. Cash has no currency of its own, so an amount for Cash is in the currency the section's charts use (the income's, SGD with no income). [auto]
6. The card or "Cash" is found on the server from the owner's typed name, ignoring capitals. When none or more than one fits, the assistant asks the existing one short question that names the cards, Cash and Not set, and shows no proposal. [auto]
7. Approve saves through the Subscriptions section's existing income and spending routes. A failed save keeps the proposal open, says it could not be saved and leaves the stored figures as they were. [auto]
8. Setting the income to the value it already has shows a proposal whose old and new values are equal; it saves nothing new and changes no figure. [auto]
9. The chat is not stored and the proposals work the same in the light and dark theme and at 375 pixels wide; a signed-out visitor or another account gets nothing from the assistant, which is already covered and is not changed. [auto]
10. Deleting an income or a spending amount is not offered: income can be set again to a new value and an amount is changed by recording a new one, as the Subscriptions section allows. [auto: narrows intent §2.4 only in that no clear action is added; the intent lists set, record and change only]
11. Two proposals approved in two tabs write in the order approved; the later replaces the earlier, as saving in the section does. [auto]

## Out of Scope

- Adding, renaming or deleting cards, tags and friend repayments (other slices of the goal).
- Answering questions about the stored income or amounts (the read-answers slice).
- Currency conversion or adding amounts of different currencies.
- A new section, chart or screen in Subscriptions.
- Publishing, or any change to Publish.
- Storing the assistant chat.

## Deferred

- Clearing the income or deleting a month's amount from the chat — deferred until the owner asks for it; the section's own screen still does it by hand.
- Recording several months in one sentence — deferred, one proposal covers one card or Cash and one month.
