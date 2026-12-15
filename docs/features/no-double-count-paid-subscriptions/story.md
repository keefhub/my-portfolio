# Take Paid Subscriptions Off The Card Or Cash Amount

```gherkin
Feature: Take paid subscriptions off the card or Cash amount
  As the owner
  I want the Monthly budget pie and the Yearly spending bars to take a subscription off the card or Cash that pays it
  So that a statement amount I enter does not count the same subscription twice

  Scenario: Owner sees a card's statement amount reduced by the subscription it pays
    Given a monthly SGD subscription "Netflix" of 20 is paid by the card "Visa"
    And the owner has recorded SGD 100 for "Visa" in "June 2026"
    When the owner opens the Monthly budget for "June 2026"
    Then the pie should show "Subscriptions" as SGD 20.00
    And the pie should show "Visa" as SGD 80.00
    And the pie should total SGD 100.00

  Scenario: Owner sees Cash reduced by a subscription paid in Cash
    Given a monthly SGD subscription "Netflix" of 20 is paid by "Cash"
    And the owner has recorded SGD 50 for "Cash" in "June 2026"
    When the owner opens the Monthly budget for "June 2026"
    Then the pie should show "Subscriptions" as SGD 20.00
    And the pie should show "Cash" as SGD 30.00

  Scenario: A card's amount never goes below zero
    Given a monthly SGD subscription "Netflix" of 20 is paid by the card "Visa"
    And the owner has recorded SGD 10 for "Visa" in "June 2026"
    When the owner opens the Monthly budget for "June 2026"
    Then the pie should show "Visa" as SGD 0.00
    And no slice should show a negative amount
    And the pie should show "Subscriptions" as SGD 20.00

  Scenario: A card's bar segment never goes below zero
    Given a monthly SGD subscription "Netflix" of 20 is paid by the card "Visa"
    And the owner has recorded SGD 10 for "Visa" in "June 2026"
    When the owner opens the Yearly spending bars for "2026"
    Then the "Visa" part of the "June" bar should be SGD 0.00
    And no bar segment should show a negative amount

  Scenario: Owner has not recorded the card's amount yet
    Given a monthly SGD subscription "Netflix" of 20 is paid by the card "Visa"
    And the owner has recorded no amount for "Visa" in "June 2026"
    When the owner opens the Monthly budget for "June 2026"
    Then the pie should show "Subscriptions" as SGD 20.00
    And the pie should not show "Visa"

  Scenario: Two subscriptions paid by the same card are both taken off it
    Given monthly SGD subscriptions "Netflix" of 20 and "Spotify" of 15 are both paid by the card "Visa"
    And the owner has recorded SGD 100 for "Visa" in "June 2026"
    When the owner opens the Monthly budget for "June 2026"
    Then the pie should show "Subscriptions" as SGD 35.00
    And the pie should show "Visa" as SGD 65.00

  Scenario: A yearly subscription is taken off the card only in its renewal month
    Given a yearly SGD subscription "Domain" of 120 renewing in March is paid by the card "Visa"
    And the owner has recorded SGD 300 for "Visa" in "March 2026" and in "April 2026"
    When the owner opens the Yearly spending bars for "2026"
    Then the "Visa" part of the "March" bar should be SGD 180.00
    And the "Visa" part of the "April" bar should be SGD 300.00

  Scenario: A subscription with payment Not set is counted as before
    Given a monthly SGD subscription "Netflix" of 20 has payment "Not set"
    And the owner has recorded SGD 100 for "Visa" in "June 2026"
    When the owner opens the Monthly budget for "June 2026"
    Then the pie should show "Subscriptions" as SGD 20.00
    And the pie should show "Visa" as SGD 100.00

  Scenario: The monthly totals and the spend pie by tag do not change
    Given a monthly SGD subscription "Netflix" of 20 is paid by the card "Visa"
    And the owner has recorded SGD 100 for "Visa" in "June 2026"
    When the owner opens the Subscriptions section
    Then the monthly total for SGD should still show SGD 20.00
    And the spend pie by tag should still show SGD 20.00 for the subscription
```

## Assumptions

1. The "Subscriptions" slice always shows every subscription in the chart's currency, whether or not a payer is set; only the payer's own slice or bar segment is reduced. [human: intent §2.4]
2. A card or Cash slice is its recorded amount for the month minus the monthly price of each subscription it pays (and the whole price of each yearly one in its renewal month), never below zero. [human: intent §2.4]
3. A payer reduced to zero shows 0 (the pie shows it as SGD 0.00 and its bar segment is 0), as intent §6 DoD 5 reads; it is not left out. A card with no amount recorded at all is still not shown. [human: intent §6]
4. The amount taken off is not carried over: a card recorded at SGD 10 with SGD 20 of subscriptions shows nothing for the card and the SGD 10 shortfall is not moved to any other slice or shown as an error. [auto]
5. A month with no amount recorded for the payer takes nothing off it, and the "Left over" slice, the over-income message and the yearly income line keep using the sum of the Subscriptions slice plus the reduced card and Cash slices. [auto]
6. A subscription whose currency is not the chart's currency is not drawn and takes nothing off any card; the existing "not included" note still names it. A payer can only be in the subscription's own currency (set-subscription-payment-method), so no card of the chart's currency is ever reduced by it. [auto]
7. A yearly subscription's renewal month comes from the renewal month stored on the subscription; a yearly subscription with a renewal day a month lacks is still taken off in that same month. [auto]
8. The charts work from the payments the Subscriptions section already loaded; a payment that could not be loaded shows the charts as before this feature, with every subscription counted and nothing taken off, and a note that the payments could not be read. [auto]
9. A payer set on a subscription applies to every month and year shown, past and future, because the choice is current, not dated. [human: intent §3]
10. This slice assumes the payment method of each subscription (Not set, Cash or a card) is stored and readable, as set-subscription-payment-method delivers; it only reads it.
11. Taxonomy sweep, each category closed by a scenario or `N/A`: invalid input N/A (this slice has no input; payments and amounts are already validated by their own slices); empty/zero state closed by "Owner has not recorded the card's amount yet" and "A card's amount never goes below zero"; boundary closed by the never-negative pie and bar scenarios; state conflict closed by Assumption 8 (payments not loaded show the charts as before) and the Not set scenario; duplicates/multiples closed by the two-subscriptions-one-card scenario; time/date closed by the yearly renewal-month scenario; unavailable service closed by Assumption 8; navigation N/A (the charts are on the existing Subscriptions section and add no route or link); offline N/A (the charts are worked out in the open page from data already loaded and the panel has no offline mode); presentation: the charts keep their existing layout, colours and tokens, with no new element, so they stay readable at 375 px in both themes as they do now, and no scenario is added; multi-actor N/A (single owner). [auto]

## Out of Scope

- Choosing or changing a subscription's payment method (set-subscription-payment-method)
- The assistant proposing a payment method (assistant-sets-subscription-payment)
- Splitting one subscription across several cards
- A per-month history of which card paid
- Changing the monthly subscription totals, renewal dates, the tag filter or the spend pie by tag
- Converting currencies or paying with a card of another currency
- Importing statements or detecting which card paid
- Publishing any of it or showing it on a public page, feed or sitemap

## Deferred

- Showing how much of a card's statement the subscriptions explain, as a label on the slice, deferred until the owner asks for it
- Warning when a statement is lower than the subscriptions it pays, deferred because the owner only asked for no double count
