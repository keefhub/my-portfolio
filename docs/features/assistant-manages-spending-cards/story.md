# Assistant Manages Spending Cards

```gherkin
Feature: The Overview assistant adds, renames and deletes spending cards
  As the site owner
  I want to type one sentence in the Overview assistant to add, rename or delete a spending card
  So that I can keep my cards up to date without opening the Subscriptions section

  Scenario: Owner asks the assistant to add a card and approves it
    Given the owner is signed in and the Subscriptions section has no card named "Visa"
    When the owner types "add a card Visa in SGD" in the Overview assistant
    Then the assistant should show a proposal to add the card "Visa" with the currency "SGD"
    And nothing should be saved yet
    When the owner approves the proposal
    Then the Subscriptions section should list the card "Visa" with "SGD", also after a reload

  Scenario Outline: Owner leaves out the currency and the assistant uses SGD
    Given the owner is signed in
    When the owner types "<instruction>" in the Overview assistant
    Then the assistant should show a proposal with the currency "SGD" marked "Suggested"
    And the assistant should not ask which currency is meant

    Examples:
      | instruction                          |
      | add a card Amex                      |
      | add a subscription Netflix 15.90 monthly on the 3rd |

  Scenario: Owner asks the assistant to rename a card
    Given the Subscriptions section has a card "Visa" in "USD"
    When the owner types "rename the Visa card to Visa Gold" in the Overview assistant
    Then the assistant should show a proposal that changes the name from "Visa" to "Visa Gold"
    And the proposal should show the currency "USD" as unchanged
    When the owner approves the proposal
    Then the Subscriptions section should list the card "Visa Gold" with "USD", also after a reload

  Scenario: Owner asks the assistant to delete a card and the proposal names what goes with it
    Given the Subscriptions section has a card "Visa" with monthly amounts, repayments and payment links
    When the owner types "delete my Visa card" in the Overview assistant
    Then the assistant should show a proposal to delete "Visa"
    And the proposal should say that its monthly amounts, its repayments and its payment links will be removed with it
    And the card should still be listed
    When the owner approves the proposal and then confirms the delete separately
    Then the card "Visa" should no longer be listed, also after a reload

  Scenario Outline: Owner does not go through with a proposal
    Given the assistant has shown a proposal to "<change>" the card "Visa"
    When the owner "<action>"
    Then the Subscriptions section should show the card "Visa" exactly as before, also after a reload

    Examples:
      | change | action                                     |
      | add    | rejects the proposal                       |
      | rename | rejects the proposal                       |
      | delete | approves it but declines the confirmation  |

  Scenario Outline: A card the section cannot hold is shown marked and cannot be approved
    Given the Subscriptions section has a card "Visa"
    When the owner types "<instruction>" in the Overview assistant
    Then the assistant should show the proposal with the problem marked: "<problem>"
    And the owner should not be able to approve it

    Examples:
      | instruction                               | problem                        |
      | add a card visa in SGD                    | a card with that name exists   |
      | add a card Cash in SGD                    | Cash is not a card             |
      | add a card in SGD with a 61-character name | the name is too long          |
      | change the Visa card's currency to EUR    | a card's currency cannot change |

  Scenario: The card named is not one single card
    Given the Subscriptions section has the cards "Visa Gold" and "Visa Debit"
    When the owner types "delete my Visa card" in the Overview assistant
    Then the assistant should ask one short question that names "Visa Gold" and "Visa Debit"
    And the question should have no Approve button
    When the owner replies "Gold"
    Then the assistant should show a proposal to delete "Visa Gold"

  Scenario: Nothing stored about cards or subscriptions is sent to the answer service
    Given the Subscriptions section has cards, subscriptions, amounts and repayments with known names and figures
    When the owner types an instruction about a card in the Overview assistant
    Then the request sent to the answer service should contain only the owner's typed words and the earlier turns already allowed
    And it should contain no stored card name, subscription name, price, amount or id

  Scenario: Saving an approved card change fails
    Given the assistant has shown a proposal to add the card "Visa" in "SGD"
    And the database cannot be reached
    When the owner approves the proposal
    Then the owner should see a message that the card could not be saved
    And the proposal should stay open so the owner can try again
    And the card list should be unchanged after a reload
```

## Assumptions

1. This slice depends on the tags slice (`assistant-manages-subscription-tags`), whose spec does not exist yet; its reply family, proposal card shape and delete-with-dependents pattern are assumed to be available, and a card proposal reuses them. [auto]
2. A card is saved through the existing cards route, and the saved card list is the same one the Subscriptions section already shows; nothing new is stored. [auto]
3. A card name follows the rules the cards area already has: trimmed, 1 to 60 characters, unique ignoring capitals, and never "Cash" in any capitals. [auto]
4. A card's currency is chosen only when the card is added; a rename proposal carries no currency, and a typed request to change the currency is shown as a marked problem, not a proposal that can be approved. [human: intent §5]
5. When no currency is typed, the proposal uses SGD and marks it "Suggested". This applies to a new card and to a new subscription, and it replaces the question the assistant asks today when a subscription's currency is missing. [human: intent §2.4]
6. A typed currency that is not one of SGD, USD, EUR, GBP, MYR, AUD or JPY is not replaced by SGD; the proposal shows the problem marked and cannot be approved. [auto]
7. A card is found by name on the server, ignoring capitals and extra words in the owner's wording; more than one match gives the existing which-one question, and no match gives a plain message that no such card exists. Cash is never offered as a card to rename or delete. [auto]
8. The delete proposal lists what goes with the card (its monthly amounts, its repayments and its payment links) before Approve, and the owner then confirms the delete in a separate step. [human: intent §2.4]
9. Changing a subscription through the assistant with no currency named keeps its stored currency; the SGD default applies to adds only. [auto]
10. Approve, Reject and the failure message behave as they do for every other assistant proposal, and the chat stays in the open page and is never stored. [auto]
11. The owner-only check runs before the body or any database call, as for every assistant request; a signed-out visitor or a non-owner gets nothing, and the public site shows nothing about cards. [auto]
12. Two browser tabs: the change that reaches the server last wins, and a card already deleted in another tab is reported as already removed, as the cards area does today. [auto]
13. Offline and time, long text and the phone layout add no new rule: the proposal card follows the assistant's existing layout at 375 pixels in both themes, and a long card name wraps. [auto]
14. A repeat of Approve (a double press) saves once, because the second add of the same name is refused as a duplicate. [auto]

## Out of Scope

- Tags, income, spending amounts and friend repayments (the other slices of this goal).
- Questions about stored cards (answered in the last slice of this goal).
- Changing a card's currency after it is added.
- Cash as a stored card, or renaming or deleting Cash.
- A new screen, chart or route in Subscriptions.
- Currency conversion.
- Publishing, and anything about cards on a public page.

## Deferred

- Setting a card's payment on a subscription through a card proposal: the existing payment proposal already covers it.
- Adding or removing several cards in one instruction: one card per instruction for now, and the assistant asks which one when an instruction fits more than one.
