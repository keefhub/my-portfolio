# Assistant Manages Friend Repayments

```gherkin
Feature: Assistant records, changes and deletes friend repayments
  As the site owner
  I want to tell the Overview assistant about a friend paying me back, or to fix or remove one
  So that my repayments stay right without opening the Subscriptions section

  Scenario: Owner records a repayment with the month named
    Given the owner has a spending card "Visa"
    When the owner types "Alex paid me back 80 on Visa in November" in the assistant
    Then the assistant should show a repayment proposal with note "Alex", amount 80, source "Visa" and month November
    And no value is marked "Suggested"
    When the owner presses "Approve"
    Then the proposal should say it was saved
    And the repayment should be listed under "Repayments" for November after a reload

  Scenario: Owner records a repayment without naming the month
    Given the owner has a spending card "Visa"
    When the owner types "Alex paid me back 80 on Visa"
    Then the assistant should show a repayment proposal for the current Singapore month
    And the month should be marked "Suggested"
    And the note, amount and source should not be marked

  Scenario: Owner changes a repayment
    Given a repayment with note "Alex" and amount 80 is recorded on "Visa" for November
    When the owner types "change Alex's repayment to 90"
    Then the assistant should show the old amount 80 and the new amount 90
    And the note, source and month should be shown unchanged
    When the owner presses "Approve"
    Then the repayment should show amount 90 after a reload

  Scenario: Owner deletes a repayment only after a separate confirmation
    Given a repayment with note "Alex" is recorded on "Visa" for November
    When the owner types "delete Alex's repayment"
    Then the assistant should show a delete proposal for that repayment
    When the owner presses "Approve"
    Then the assistant should ask the owner to confirm the delete
    And the repayment should still be listed
    When the owner confirms the delete
    Then the repayment should no longer be listed after a reload

  Scenario: Owner asks for an amount the section cannot hold
    Given the owner has a spending card "Visa"
    When the owner types "Alex paid me back 0 on Visa in November"
    Then the assistant should show the proposal with the amount marked as not valid
    And "Approve" should not be available
    And no repayment should be saved

  Scenario: Owner's wording fits more than one repayment
    Given two repayments with note "Alex" are recorded for different months
    When the owner types "delete Alex's repayment"
    Then the assistant should ask which one, naming each by note, month and amount
    And the question should have no "Approve"
    And nothing should be saved or deleted

  Scenario: Owner rejects a repayment proposal
    Given the assistant shows a repayment proposal
    When the owner presses "Reject"
    Then the proposal should be closed
    And the repayments should be the same after a reload

  Scenario: Stored repayment details stay on the site
    Given repayments and cards are recorded
    When the owner types any repayment instruction in the assistant
    Then the request sent to the answer service should contain the owner's typed words
    And it should contain no stored note, amount, card name or id
    And the public site should show nothing about repayments
```

## Assumptions

1. The model only works out the action (add, change or delete) and the typed fields; the server finds the card and the repayment from freshly read data, so no stored value is sent out. [human: intent §5]
2. A card or Cash is named in the instruction; a name that matches no single card becomes the existing one-question flow naming the cards and Cash, as for a subscription's payer, and the proposal waits for the answer. [auto]
3. A repayment has no currency of its own: it takes its card's currency, and Cash shows in the Cash currency of the section. No conversion happens. [auto]
4. A source the owner did not name is asked about, never guessed; only the month is defaulted. [auto]
5. A missing month is the current Singapore month, marked "Suggested", worked out the way the earlier income-and-spending slice does it. [human: intent §2.4]
6. A change keeps every value the owner did not mention, and a repayment is found by its note, with its month or amount as helpers; the which-one question reuses the existing wording and the owner's reply is read on the server. [auto]
7. The values are checked by the repayment rules that exist today (note 1 to 100 characters, amount above 0 up to 1,000,000,000 with at most two decimals); anything outside them is shown marked and cannot be approved. [human: intent §2.4]
8. Approve saves through the existing repayments route, so a failed save shows its usual message, keeps the proposal open and loses nothing. [auto]
9. A repayment is not a saved-version item, so nothing is added to the history. [auto]
10. This slice overrides the earlier ruling that the assistant never reads or writes repayments; its standing documents are amended accordingly. [human: intent §2.4]
11. A change that would move a repayment to a card the owner removed meanwhile is refused with the section's usual message. [auto]
12. Edge-case sweep, each category closed: (1) Empty and zero: with no repayment recorded a change or delete instruction gets the plain message that none matches and nothing is proposed; an amount of 0 is covered by the "cannot hold" scenario; with no card and no Cash named the source question applies (assumption 4). (2) Boundaries and invalid input: the amount and note limits of assumption 7 and the unapprovable scenario. (3) Many matches: the which-one scenario. (4) Failure and errors: assumption 8, and an unavailable answer service shows the assistant's usual failure message and saves nothing. (5) Permissions: N/A — the owner check on the assistant route is unchanged and the sign-in slices already prove it; the stored-details scenario covers what leaves the site. (6) Navigation: N/A — the chat lives in the open page and is never stored, so leaving the Overview closes an open proposal and saves nothing. (7) Offline and time: N/A for offline, since an approve with no connection fails like any failed save (assumption 8); the month default follows the Singapore month (assumption 5). (8) Presentation: the proposal card reuses the existing card at 375 px and in both themes, a human-only check named in the intent. (9) Multi-actor: N/A — one owner; a card or repayment removed in another tab meanwhile is handled by assumption 11 and a repayment gone before Approve shows the section's usual not-found message. (10) Data integrity: no stored value leaves the site, and nothing is published or saved without Approve (scenarios on rejecting and on stored details). [auto]

## Out of Scope

- Answering questions about repayments (the next slice)
- Changing a card, the income or a monthly amount
- Any change to the charts or to how repayments lower a card's month
- Currency conversion
- Publishing, and storing the assistant chat

## Deferred

- Recording several repayments from one sentence — deferred, one proposal per instruction keeps Approve clear
