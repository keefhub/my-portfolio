# Assistant Sets Subscription Payment

```gherkin
Feature: Ask the assistant to say how a subscription is paid
  As the site owner
  I want the Overview assistant to propose the payment of a subscription
  So that I can add or change a subscription "paid by Visa" in one sentence

  Scenario: The assistant proposes a new subscription paid by a card and saves it after Approve
    Given the owner is signed in and has a card named "Visa" in SGD
    When the owner types "add Netflix, SGD 15.90 a month, renews on the 5th, paid by Visa" in the assistant
    Then the chat should show a proposed new subscription "Netflix" with the payment "Visa"
    And nothing should be saved yet
    When the owner presses Approve
    Then the Subscriptions list should show "Netflix" with the payment "Visa"
    And after the owner reloads the page "Netflix" should still show the payment "Visa"

  Scenario Outline: The assistant changes or clears the payment of a subscription
    Given the owner has a subscription "Netflix" in SGD paid by "Visa"
    When the owner types "<instruction>" in the assistant
    Then the chat should show a proposed change of "Netflix" with the payment changing from "Visa" to "<new payment>"
    And after the owner presses Approve "Netflix" should show the payment "<new payment>" after a reload

    Examples:
      | instruction                        | new payment |
      | Netflix is paid by Cash now        | Cash        |
      | Netflix is not paid by a card now  | Not set     |

  Scenario: A change that does not mention payment keeps the payment
    Given the owner has a subscription "Netflix" in SGD paid by "Visa"
    When the owner types "change Netflix to SGD 17.90" in the assistant
    Then the chat should show a proposed change of the price only, with no change of payment
    And after the owner presses Approve "Netflix" should show the price 17.90 and still show the payment "Visa" after a reload

  Scenario Outline: A card name the assistant cannot match to one card is asked about
    Given the owner has cards named "Visa" and "Visa Gold" in SGD
    When the owner types "add Netflix, SGD 15.90 a month, renews on the 5th, paid by <typed name>" in the assistant
    Then the chat should ask one short question naming the cards the owner can pick
    And the question should have no Approve and nothing should be saved
    When the owner answers with one of the named cards
    Then the chat should show the proposal with that card as the payment

    Examples:
      | typed name |
      | Mastercard |
      | Vis        |

  Scenario: A card in another currency cannot be approved as the payer
    Given the owner has a card named "Amex" in USD
    When the owner types "add Netflix, SGD 15.90 a month, renews on the 5th, paid by Amex" in the assistant
    Then the chat should show the proposal with the payment "Amex" marked as not allowed
    And the proposal should have no working Approve
    And nothing should be saved

  Scenario: The assistant saves the subscription but the payment cannot be saved
    Given the chat shows a proposed new subscription "Netflix" paid by "Visa"
    And the owner deleted the card "Visa" in another tab
    When the owner presses Approve
    Then the chat should say that the payment was not saved
    And "Netflix" should be in the Subscriptions list with the payment "Not set"

  Scenario: A typed card name stays on the site and only the owner can ask
    Given the owner has a card named "Visa Platinum 4417"
    When the owner types "add Netflix, SGD 15.90 a month, paid by Visa Platinum" in the assistant
    Then no stored card name or id should be sent to the outside answer service, only what the owner typed
    And a request from a visitor who is signed out or not the owner should be refused before anything is read or sent
    And nothing should be published, and the payment should appear on no public page, feed or sitemap
```

## Assumptions

1. The assistant may propose a payment of Not set, Cash or one card when it adds or changes a subscription, shown on the proposal and saved only after Approve, through the existing payment route and the existing Subscriptions route. [human: intent §2.4]
2. A payment the owner typed is shown as typed and is never marked "Suggested"; the assistant never picks a payment the owner did not name. [auto]
3. A change that does not mention payment shows no payment change and keeps the stored payment, because the subscription's six values and its payment are saved apart. [human: intent §5]
4. The card name the owner typed is matched on the server, ignoring capital letters, against the cards the server reads. Only an exact full name picks a card; no match, or more than one, becomes the one short question of `assistant-asks-when-unsure`, built on the server from the cards it read, never sent to the answer service. [human: intent §5]
5. A card in another currency than the subscription is shown on the proposal marked as not allowed and cannot be approved, as any value the section cannot hold is. The server still refuses it. [human: intent §5]
6. When the subscription is saved and the payment save then fails, the owner sees that the payment was not saved and the subscription keeps its earlier payment (Not set for a new one). [auto]
7. The assistant's payment change leaves no saved version, is not published and is not part of Publish; no outside service gets more than the owner's typed instruction. [human: intent §5]
8. Taxonomy sweep. Empty and zero: an owner with no cards can still say Cash or Not set, and a card name then becomes the question. Boundaries and precision: card names follow the cards' own limits. Invalid input: covered by the other-currency scenario. Duplicates: two cards that match a typed name are the question scenario. State conflicts: a card deleted before Approve is the payment-not-saved scenario. Persistence failure and unavailable service: a failed answer service gives the plain message of `assistant-adds-task` and saves nothing. Navigation: a reload loses an unapproved proposal and saves nothing. Offline and time: not relevant, no date is computed. Presentation: the proposal's payment line reads at 375 pixels wide in both themes, using the site's colour tokens. Multi-actor: only the owner reaches the assistant, checked first. [auto]

## Out of Scope

- Splitting one subscription across several cards
- A history of which card paid in which month
- Paying with a card in another currency, or any currency conversion
- Choosing a payment from the assistant for a tag, or any change to tags
- Importing statements or detecting the payer automatically
- Any change to the monthly totals, renewal dates, charts or spend pie by tag

## Deferred

None.
