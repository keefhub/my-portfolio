# Subscription Monthly Totals

```gherkin
Feature: See the monthly total of my subscriptions in each currency
  As the site owner
  I want the Subscriptions section to show what I spend each month in each currency
  So that I can read my monthly spending without doing any sums

  Scenario: Owner sees yearly plans counted at a twelfth next to monthly plans
    Given the owner is signed in and has opened the Subscriptions section
    And there is an SGD monthly subscription priced at SGD 10
    And there is an SGD yearly subscription priced at SGD 120
    When the owner looks at the monthly totals
    Then the owner should see an SGD monthly total of "SGD 20.00"

  Scenario: Another currency has its own total and leaves the SGD total unchanged
    Given the owner has an SGD monthly total of "SGD 20.00"
    When the owner adds a USD monthly subscription priced at USD 5
    Then the owner should see a USD monthly total of "USD 5.00"
    And the SGD monthly total should still read "SGD 20.00"
    And no total should show SGD and USD amounts added together

  Scenario: A currency with no subscription shows no total
    Given the owner has subscriptions only in SGD and USD
    When the owner looks at the monthly totals
    Then the owner should see totals for SGD and USD only
    And no total should be shown for EUR, GBP, MYR, AUD or JPY

  Scenario: A yearly price that does not divide evenly is shown to two decimals
    Given the owner has one SGD yearly subscription priced at SGD 100
    When the owner looks at the monthly totals
    Then the owner should see an SGD monthly total of "SGD 8.33"

  Scenario: A free subscription still gives its currency a total of zero
    Given the owner has one EUR monthly subscription priced at EUR 0
    When the owner looks at the monthly totals
    Then the owner should see a EUR monthly total of "EUR 0.00"

  Scenario: Totals follow a change or a confirmed delete of a subscription
    Given the owner has an SGD monthly total of "SGD 20.00" made of an SGD 10 monthly plan and an SGD 120 yearly plan
    When the owner deletes the SGD 120 yearly plan and confirms
    Then the owner should see an SGD monthly total of "SGD 10.00"
    And when the owner deletes the last SGD subscription and confirms, no SGD total should be shown

  Scenario: Totals cannot be read
    Given the owner has subscriptions
    And the Subscriptions section cannot load them
    When the owner opens the Subscriptions section
    Then the owner should see "The subscriptions could not be loaded."
    And no total, including a total of zero, should be shown

  Scenario: Totals fit a phone screen in both themes
    Given the owner has subscriptions in all seven currencies
    When the owner opens the Subscriptions section at 375 pixels wide in the light theme and again in the dark theme
    Then every total should be fully readable with no sideways scrolling
```

## Assumptions

1. The total is worked out in the browser from the subscriptions the section has already loaded, each time the section loads or its list changes; it stores nothing and adds no new route. [auto]
2. A yearly price is divided by 12 and each total is shown to two decimals for every currency, JPY included, with the currency code in front. Rounding happens only when the total is displayed, never on each plan. [auto]
3. A price of zero is allowed by the section that adds subscriptions, so a currency whose only plans are free shows a total of 0.00, while a currency with no subscription shows none. [auto]
4. Totals appear in a fixed currency order (SGD, USD, EUR, GBP, MYR, AUD, JPY), so the screen does not reshuffle when a plan is added. [auto]
5. Amounts of different currencies are never added, converted or shown as one figure, and no exchange rate is used. [human: intent §2.4]
6. The failed-load message is the section's existing one from the add-and-list slice; if that slice words it differently, its words win and this story's scenario uses them. [auto]
7. Two browser tabs each work out totals from what they loaded; a tab shows another tab's change after a reload, as the rest of the section does. [auto]
8. Totals are a view of the section only; they are not published, not in global search, Ask, the menu counts or the Overview cards, and are on no public page. [human: intent §3]
9. Taxonomy sweep for the categories above not covered by a scenario: (3 Invalid input) N/A, totals have no input of their own; a price is checked by the section that adds or changes subscriptions. (4 Duplicates) N/A, two subscriptions with the same name or price are two plans and both are counted; the rule against duplicate names, if any, belongs to the add slice. (7 Navigation and interruption) N/A, totals are worked out from the loaded list each time the section opens, so leaving and returning, or a reload, simply works them out again and nothing is left half done. (8 Offline and time) N/A, totals read no clock; an unreachable server is the "Totals cannot be read" scenario. (10 Multi-actor and permissions) N/A, only the signed-in owner can open the section, as the add slice already asserts, and a second tab is Assumption 7. [auto]

## Out of Scope

- Converting between currencies or any combined total across currencies
- Totals per year, per quarter or per week, and any history or chart of spending
- Showing a total on the Overview or in a notification
- Totals of a filtered or searched subset of the list
- Marks for renewals coming up soon and next renewal dates (their own slice)

## Deferred

- Rounding a yearly share to whole units for JPY, deferred until the owner asks for it
