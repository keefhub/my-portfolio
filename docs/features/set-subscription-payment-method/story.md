# Set Subscription Payment Method

```gherkin
Feature: Say how each subscription is paid
  As the site owner
  I want to pick Cash or one of my cards as the payer of each subscription
  So that I can later enter a statement amount without that subscription being counted twice

  Scenario: Owner adds a subscription paid by a card and sees it after a reload
    Given the owner is signed in and has a card named "Visa" in SGD
    When the owner adds a subscription named "Notion" at SGD 20 monthly and picks the payment "Visa"
    Then the Subscriptions list should show "Notion" with the payment "Visa"
    And after the owner reloads the page "Notion" should still show the payment "Visa"

  Scenario Outline: Owner changes or clears the payment of a subscription
    Given the owner has a card named "Visa" in SGD
    And the owner has a subscription named "Notion" in SGD paid by "Visa"
    When the owner changes the payment of "Notion" to "<new payment>" and saves
    Then "Notion" should show the payment "<new payment>"
    And after the owner reloads the page "Notion" should still show the payment "<new payment>"

    Examples:
      | new payment |
      | Cash        |
      | Not set     |

  Scenario Outline: Other changes keep the payment of a subscription
    Given the owner has a subscription named "Notion" in SGD paid by "Visa"
    When the owner changes its <what> and saves
    Then "Notion" should show the new <what> and still show the payment "Visa"
    And after the owner reloads the page "Notion" should still show the payment "Visa"

    Examples:
      | what  |
      | name  |
      | price |
      | tag   |

  Scenario: A card in another currency cannot be the payer
    Given the owner has a card named "Visa" in SGD and a card named "Amex" in USD
    And the owner has a subscription named "Notion" in USD with no payment
    When the owner opens the payment choice of "Notion"
    Then the choice should offer "Not set", "Cash" and "Amex" but not "Visa"
    And a request that names "Visa" as the payer of "Notion" should be refused
    And "Notion" should keep showing the payment "Not set"

  Scenario: Changing a subscription's currency clears a payer in the old currency
    Given the owner has a card named "Visa" in SGD
    And the owner has a subscription named "Notion" in SGD paid by "Visa"
    When the owner changes the currency of "Notion" to USD and saves
    Then "Notion" should show the payment "Not set"
    And after the owner reloads the page "Notion" should still show the payment "Not set"

  Scenario: Deleting a card leaves its subscriptions in the list as Not set
    Given the owner has a card named "Visa"
    And the owner has 2 subscriptions paid by "Visa" and 1 subscription paid by "Cash"
    When the owner deletes "Visa" and confirms
    Then the Subscriptions list should still show all 3 subscriptions
    And the 2 subscriptions that "Visa" paid should show the payment "Not set"
    And the subscription paid by "Cash" should still show "Cash"
    And after the owner reloads the page the same should hold

  Scenario: A request that does not come from the owner is refused
    Given a visitor who is signed out, or signed in with a Google account that is not the owner's
    When that visitor asks the site to read or change the payment of a subscription
    Then the request should be refused
    And no subscription's payment should be read or changed
    And no payment should appear on any public page, feed or sitemap, in Publish or its Not live list, in global search, Ask, the menu counts or the Overview

  Scenario: The payment choice and label fit a phone in both themes
    Given the owner has 12 subscriptions, some paid by a card with a 60-character name
    When the owner opens the Subscriptions section at 375 pixels wide, in the light theme and then in the dark theme
    Then every payment label and the payment choice should be readable with no sideways scrolling
    And the payment choice should be reachable with the keyboard alone
```

## Assumptions

1. A subscription has one payment method: Not set, Cash or one card. Not set is the starting value, so every subscription that exists before this feature shows "Not set". [human: intent §2.4]
2. The payment choice sits in the add and change form beside the tag choice, and each row shows its payment in words, never by colour alone. [auto]
3. The choice always offers "Not set" and "Cash", so with no cards (or no card in the subscription's currency) it still offers those two. [auto]
4. The payment is stored apart from the subscription's six values, as a tag is, so saving the six values, a tag change or any request that does not name payment never changes it. [human: intent §8]
5. A card in another currency is refused by the server; Cash fits every currency. [human: intent §2.4, §5]
6. Changing a subscription's currency to one that its card does not share sets the payment back to Not set; a payer of Cash stays. [auto]
7. Deleting a card sets its subscriptions to Not set and keeps the subscriptions themselves. [human: intent §2.4, §5]
8. If saving the payment fails after the subscription itself was saved, the owner sees a message that the payment was not saved and the subscription keeps its earlier payment. [auto]
9. Saving the same payment twice, or from two open tabs, leaves one payment; the last save wins, as for tags. [auto]
10. This slice shows and stores the payment only; the charts change in the next slice, so totals and the spend pie by tag stay as they are. [auto]
11. Nothing here is published, has saved versions, or is sent to an outside service. [human: intent §5]
12. Currency changing the payer is derived from the intent's same-currency rule (§5), which is why Assumption 6 cites it. [auto]
13. Taxonomy sweep, each category closed: empty or missing data is closed by the "Not set" starting value and by the scenario "A card in another currency cannot be the payer" (no card offered); invalid input is closed by the same scenario (a refused payer); permissions are closed by "A request that does not come from the owner is refused"; state conflict and concurrency are closed by Assumption 9; unavailable service is closed by Assumption 8; deletion cascades are closed by "Deleting a card leaves its subscriptions in the list as Not set"; navigation and reload are closed by the reload steps of the first three scenarios; presentation is closed by "The payment choice and label fit a phone in both themes"; multi-actor is N/A, because there is one owner and Assumption 9 covers two tabs; offline is N/A, because the panel needs the server for every save and shows the existing save-failure message, with nothing queued or stored in the browser; time and date is N/A, because the payment holds no date and is not tied to a month or a renewal.

## Out of Scope

- Splitting one subscription across several cards
- A history of which card paid in which month
- Paying a subscription with a card in another currency, or any currency conversion
- Taking paid subscriptions off the card amounts in the Monthly budget pie and Yearly spending bars
- The Overview assistant proposing a payment method
- Importing statements or detecting the payer automatically
- Any change to the monthly totals, renewal dates, tag filter or spend pie by tag

## Deferred

- Taking paid subscriptions off the payer's recorded amount in the charts, deferred to the next slice, which needs the stored payer
- The assistant setting the payment, deferred to the last slice, which needs the route and the stored link to save through
