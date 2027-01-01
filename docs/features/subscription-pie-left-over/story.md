# Left Over Slice And Over-Budget Note On The Subscription Pie

```gherkin
Feature: See what share of my income is left after my subscriptions
  As the site owner
  I want the subscription pie to show a "Left over" slice and tell me when my subscriptions cost more than I earn
  So that I can judge at a glance whether my subscriptions are reasonable

  Scenario: Owner sees a Left over slice beside the tag slices
    Given the owner has set a monthly income of SGD 5,000.00
    And the owner has SGD subscriptions with a monthly cost of SGD 750.00 in total
    When the owner opens the Subscriptions section
    Then the pie should show a "Left over" slice of SGD 4,250.00 at 85%
    And the tag slices should still show their own amounts and shares of the same pie

  Scenario: Owner's subscriptions cost exactly the monthly income
    Given the owner has set a monthly income of SGD 750.00
    And the owner has SGD subscriptions with a monthly cost of SGD 750.00 in total
    When the owner opens the Subscriptions section
    Then the pie should show no "Left over" slice
    And the owner should not see a note that spending is over income

  Scenario: Owner's subscriptions cost more than the monthly income
    Given the owner has set a monthly income of SGD 500.00
    And the owner has SGD subscriptions with a monthly cost of SGD 620.50 in total
    When the owner opens the Subscriptions section
    Then the pie should show no "Left over" slice
    And the owner should see "Spending is SGD 120.50 over your income"
    And the tag slices should still show their amounts and shares

  Scenario: Owner has an income but no subscription in its currency
    Given the owner has set a monthly income of USD 3,000.00
    And the owner has only SGD subscriptions
    When the owner opens the Subscriptions section
    Then the pie should show one "Left over" slice of USD 3,000.00 at 100%
    And the SGD subscriptions should be named as not in this chart

  Scenario: Subscriptions in another currency do not change the Left over slice
    Given the owner has set a monthly income of SGD 5,000.00
    And the owner has SGD subscriptions with a monthly cost of SGD 750.00 in total
    And the owner has a USD subscription of USD 20.00 a month
    When the owner opens the Subscriptions section
    Then the "Left over" slice should show SGD 4,250.00
    And the USD subscription should be named as not in this chart

  Scenario: Owner changes the monthly income and the Left over slice follows
    Given the owner has set a monthly income of SGD 5,000.00 with SGD subscriptions costing SGD 750.00 a month
    When the owner saves a monthly income of SGD 2,000.00
    Then the "Left over" slice should show SGD 1,250.00 at 63%

  Scenario: Owner's income cannot be read when the chart opens
    Given the monthly income could not be loaded
    When the owner opens the Subscriptions section
    Then the owner should see a message that the income could not be loaded
    And the pie should show no "Left over" slice
    And the owner should not see "Income is not set"

  Scenario: Owner views the Left over slice on a phone in either theme
    Given the owner has set a monthly income and has subscriptions in its currency
    When the owner opens the Subscriptions section at 375 pixels wide in the light theme and then in the dark theme
    Then the "Left over" slice, its amount, its share and any over-income note should be readable
    And the page should not scroll sideways
```

## Assumptions

1. The Left over amount is the income minus that currency's monthly subscription spend (a yearly price counted as a twelfth, as the monthly totals do), rounded once to two decimals. [human: intent §2.4]
2. Left over is worked out only in the income's currency. A subscription in another currency is neither subtracted nor converted and stays named as not in the chart. [human: intent §5]
3. Shares are whole percentages of the pie's total, which is the tag spend plus the Left over slice, so with a Left over slice the total is the income. A rounded share can leave the visible shares summing to 99% or 101%. [auto]
4. Spend equal to income gives a Left over of zero: no Left over slice and no over-income note. [auto]
5. The over-income note names the amount by which spend exceeds income in the income's currency, in the wording "Spending is SGD 120.50 over your income". Income of zero with any spend counts as over income. [auto]
6. With income set and no spend in its currency, the pie is one Left over slice at 100%. With income of zero and no spend, the chart's existing "Nothing to chart" line applies and no slice is drawn. [auto]
7. The Left over slice and the over-income note are worked out in the browser each time the section loads or the income, a subscription or a tag changes. They store nothing and add no table, route, migration, setting or dependency. The slice's colour comes from the `globals.css` tokens and is not one of the tag colours. [auto]
8. Left over amounts, shares and the note are also listed as text beside the pie, as the tag slices are, so they read at 375 pixels and to assistive technology. A status is never shown by colour alone. [auto]
9. When the income cannot be read, the section says so and shows the spend by tag only, never "Income is not set", because an unreadable income is not an unset one. [auto]
10. Owner-only access, refusal of a bad income, and the rule that none of this appears on a public page, in Publish, search, Ask, the menu counts, the Overview or an outside service are pinned by the earlier slices that own the routes. This slice adds no route or storage. [auto]
11. Invalid & malformed input: N/A — this slice takes no input; the income and subscriptions it reads were checked when they were saved by the earlier slices. [auto]
12. Duplicates & collisions: N/A — there is one income and one Left over slice at most; the slice is worked out from stored values and has nothing to collide. [auto]
13. Offline & time: N/A — the slice reads no clock and no date; a renewal date does not change spend, and a server that cannot be reached is the "income cannot be read" scenario. [auto]

## Out of Scope

- Converting between currencies or adding amounts of different currencies
- More than one income amount, income history or a per-month record
- Setting the income from the chart
- A saved or exported copy of the chart
- Managing tags or income from the Overview assistant

## Deferred

- A warning before spending reaches the income, such as a share threshold, because the owner asked only for the over-income case
- A Left over slice for other currencies in one view, because each needs its own income and the intent allows one
