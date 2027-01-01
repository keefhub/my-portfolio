# Assistant Answers Subscription Questions

```gherkin
Feature: The Overview assistant answers questions about the stored Subscriptions data
  As the site owner
  I want to ask the Overview assistant about my subscriptions, cards, income and repayments in one sentence
  So that I get a correct answer from my own stored figures without opening the Subscriptions section

  Scenario: Owner asks what they spend a month on subscriptions
    Given the owner has subscriptions in SGD and in USD
    And the Subscriptions section shows a monthly total for each of those currencies
    When the owner types "what do I spend a month on subscriptions?" in the assistant
    Then the assistant should answer with one monthly total per currency
    And each total should match the figure the Subscriptions section shows
    And the answer should have no Approve button

  Scenario: Owner asks what renews this week
    Given the Subscriptions section marks two subscriptions "Coming up soon"
    And a third subscription renews in 9 days
    When the owner types "what renews this week?" in the assistant
    Then the assistant should list the two subscriptions with their renewal dates
    And the third subscription should not be listed

  Scenario: Owner asks what a card spent in a month
    Given the owner has a card "Visa" with USD 420 recorded for November 2026
    When the owner types "what did Visa spend in November?" in the assistant
    Then the assistant should answer "Visa" and "November 2026" with "USD 420.00", the card's own currency

  Scenario: Owner asks about a month with no amount recorded
    Given the owner has a card "Visa" with nothing recorded for October 2026
    When the owner types "what did Visa spend in October?" in the assistant
    Then the assistant should say that no amount is recorded for Visa in October 2026
    And the assistant should not answer zero

  Scenario: Owner asks for the income and for a list of tags, cards or repayments
    Given the owner has set a monthly income, two tags, two cards and one friend repayment
    When the owner asks the assistant for the income, the tags, the cards and the repayments, one question each
    Then each answer should list what is stored, as the Subscriptions section shows it
    And no answer should change anything

  Scenario: Owner asks about a card name that fits more than one card
    Given the owner has the cards "Visa Travel" and "Visa Daily"
    When the owner types "what did Visa spend in November?" in the assistant
    Then the assistant should ask one short question naming "Visa Travel" and "Visa Daily"
    And when the owner replies "Daily" the assistant should answer for "Visa Daily"

  Scenario: Owner asks and the stored data cannot be read
    Given the Subscriptions data cannot be read right now
    When the owner types "what do I spend a month on subscriptions?" in the assistant
    Then the assistant should say the answer is not available right now
    And the assistant should not show a total of zero

  Scenario: Stored values never reach the outside answer service
    Given the owner has subscriptions, tags, cards, income, spending amounts and repayments stored
    When the owner asks any of the questions above
    Then the request sent to the outside answer service should contain only the owner's typed words and the earlier typed and written texts of the chat
    And it should contain no stored name, price, amount or id

  Scenario: Someone who is not the owner asks the assistant a question
    Given a visitor is signed out or signed in as someone other than the owner
    When that visitor sends a question to the assistant
    Then the visitor should receive no answer and no stored figure
    And the public site should show nothing about subscriptions
```

## Assumptions

1. The questions the assistant answers are: monthly total per currency, renewals within the next 7 Singapore days, a card's or Cash's amount for a month, the income, a month's left over, and lists of tags, cards and repayments. [auto]
2. The model only works out which question is meant and its typed words (a card name, a month); the server finds the data, reads it fresh for that request and writes the answer text. [human: intent §2.4]
3. Answers use the Subscriptions section's own figure rules, so a total or a "Coming up soon" list in the chat equals the screen. [auto]
4. Currencies are never added together or converted; an answer gives one figure per currency. [human: intent §8]
5. A month with no recorded amount is answered as "none recorded", never as zero. [auto]
6. A month the owner leaves out of a card question is the current Singapore month, shown in the answer as the month used. [auto]
7. A question that fits more than one card uses the existing server-built which-one question, and the reply is read on the server. [auto]
8. If the data cannot be read the answer says it is not available and shows no figure. [auto]
9. A message that is not a Subscriptions question or request is handled as before. [auto]
10. An answer is shown in the open chat only; nothing is stored, published or changed. [human: intent §3]
11. Edge sweep: empty state is the "none recorded" and empty-list answers; boundaries, invalid input and duplicates are the month default and which-one question above; persistence failure is the unreadable-data scenario (nothing is written, so no save failure exists); time is the Singapore day for "this week"; phone width and dark mode are human-only checks; the owner-only dimension is the last scenario, and two tabs are N/A because answers read fresh and write nothing. [auto]

## Out of Scope

- A model-written answer from stored data
- Currency conversion, exchange rates or a combined total across currencies
- Any proposal to add, change or delete (covered by the four earlier slices)
- New charts, screens or sections in Subscriptions
- Questions about sections other than Subscriptions
- Storing the chat

## Deferred

- Free-form analytical questions ("which subscription costs most?") — deferred, the fixed set above covers what the section already computes
