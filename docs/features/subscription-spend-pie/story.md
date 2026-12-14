# Pie Of Monthly Subscription Spend By Tag

```gherkin
Feature: Pie of monthly subscription spend by tag
  As the site owner
  I want a pie chart of my monthly subscription spend by tag in one currency
  So that I can see which group of subscriptions costs the most each month

  Scenario: Owner sees one slice per tag
    Given the owner is signed in and has not set a monthly income
    And "Netflix" at SGD 20.00 monthly and "Spotify" at SGD 10.00 monthly are tagged "Entertainment"
    And "GitHub" at SGD 10.00 monthly is tagged "Work"
    When the owner opens the Subscriptions section
    Then the owner should see a pie chart with a slice "Entertainment" and a slice "Work"
    And the "Entertainment" slice should show "SGD 30.00" and "75%"
    And the "Work" slice should show "SGD 10.00" and "25%"
    And the same amounts and shares should be listed as text beside the pie

  Scenario: Subscriptions with no tag form an Untagged slice
    Given the owner has set a monthly income in "SGD"
    And "Netflix" at SGD 20.00 monthly is tagged "Entertainment"
    And "Domain" at SGD 20.00 monthly has no tag
    When the owner opens the Subscriptions section
    Then the pie should have a slice "Entertainment" showing "SGD 20.00" and "50%"
    And the pie should have a slice "Untagged" showing "SGD 20.00" and "50%"

  Scenario: A yearly price counts as a twelfth of its price
    Given the owner has set a monthly income in "SGD"
    And "Domain" at SGD 120.00 yearly is tagged "Work"
    When the owner opens the Subscriptions section
    Then the "Work" slice should show "SGD 10.00"

  Scenario: Subscriptions in another currency are named and left out of the pie
    Given the owner has set a monthly income in "SGD"
    And "Netflix" at SGD 20.00 monthly is tagged "Entertainment"
    And "Notion" at USD 8.00 monthly is tagged "Work"
    When the owner opens the Subscriptions section
    Then the pie should have a slice "Entertainment"
    And the pie should have no slice "Work"
    And the owner should see "Not in this chart: Notion (USD)"
    And no amount in the pie should include "USD 8.00" or a converted value

  Scenario: Without an income the pie shows spend by tag and says income is not set
    Given the owner has not set a monthly income
    And "Netflix" at SGD 20.00 monthly is tagged "Entertainment"
    And "Notion" at USD 8.00 monthly is tagged "Work"
    When the owner opens the Subscriptions section
    Then the owner should see a pie with the slice "Entertainment" showing "SGD 20.00" and "100%"
    And the owner should see "Income is not set"
    And "Notion (USD)" should be named as not in this chart

  Scenario: With no subscriptions there is nothing to chart
    Given the owner has not set a monthly income
    And the owner has no subscriptions
    When the owner opens the Subscriptions section
    Then the owner should see "Nothing to chart"
    And no pie should be drawn

  Scenario: A subscription whose tag was deleted counts as Untagged
    Given "Netflix" at SGD 20.00 monthly had the tag "Entertainment", which the owner then deleted
    When the owner opens the Subscriptions section
    Then the pie should have a slice "Untagged" showing "SGD 20.00"
    And the pie should have no slice "Entertainment"

  Scenario: Two tags with the same name in different capitals share one slice
    Given the owner has no tag "work" and "Work" side by side because tag names are unique ignoring capitals
    And "GitHub" at SGD 10.00 monthly and "Domain" at SGD 10.00 monthly are both tagged "Work"
    When the owner opens the Subscriptions section
    Then the pie should have exactly one slice "Work" showing "SGD 20.00"

  Scenario: A subscription with several tags counts once in the pie
    Given "Netflix" at SGD 20.00 monthly is tagged "Entertainment" and "Home"
    When the owner opens the Subscriptions section
    Then the total of all slices should be "SGD 20.00", not "SGD 40.00"

  Scenario: The chart says so when subscriptions or tags cannot be read
    Given the owner's subscriptions or tags cannot be read
    When the owner opens the Subscriptions section
    Then the owner should see a plain message that the chart could not be loaded
    And no pie, slice or "Nothing to chart" line should be shown
    And no amount should be shown as zero

  Scenario: The chart fits a phone screen in both themes
    Given the owner has subscriptions in two tags and an income in "SGD"
    When the owner opens the Subscriptions section at a width of 375 pixels in the light theme
    And the owner switches to the dark theme
    Then the pie, its labels and its amounts should be fully visible in both themes
    And the page should not scroll sideways

  Scenario: Chart figures never reach the public site
    Given the owner's Subscriptions section shows a pie of spend by tag
    When a visitor who is not signed in opens the public site, its feeds and its sitemap
    Then the visitor should see no tag, subscription amount or chart
    And the chart should not be listed in Publish, the Not live list, global search, Ask, the menu counts or the Overview
```

## Assumptions

1. The pie is drawn only from subscriptions priced in one currency: the income's currency when an income is set, otherwise the first of SGD, USD, EUR, GBP, MYR, AUD, JPY that has a subscription. A fixed order needs no extra control. [auto]
2. This slice draws spend slices only; the Left over slice and the over-income note belong to the next slice, so with an income set the pie shows no Left over slice yet. [auto]
3. A yearly price counts as a twelfth, and a slice amount is the monthly sum rounded once to two decimals, as the monthly totals do. [auto]
4. A share is a whole percentage of the sum of the slices drawn, so with spend slices only the shares add up to about 100%. [auto]
5. A tag with no subscriptions in the chart's currency has no slice, and Untagged has a slice only when untagged subscriptions exist in that currency. [auto]
6. Slice colours come from the existing colour tokens in a fixed order, and every slice also has a text label, so colour is never the only cue. [auto]
7. Each slice's amount and share are also listed as text beside the pie, so they are readable at 375 pixels and by a screen reader. [auto]
8. The pie is drawn in the browser from the loaded subscriptions, their tags and the saved income; it stores nothing and adds no table or route. [auto]
9. Recharts, already installed and approved, draws the pie and loads only when the chart shows; the standing rule that only the burndown chart uses it is amended to name this chart too. [human: intent §4]
10. The chart is never part of Publish, the Not live list, global search, Ask, the menu counts, the Overview or any outside service. [human: intent §3, §5]
11. When no subscription exists in the chart's currency, a plain "Nothing to chart" line replaces the pie, with or without an income. [auto]
12. Subscriptions in other currencies are named under the chart with their currency code and are never added, converted or drawn. [human: intent §2.4]

13. Where the next slice (subscription-pie-left-over) adds an income-based Left over slice, the shares of an income-set pie become shares of income; this slice's scenarios therefore assert shares and "only the slices" only with no income set, and with an income set assert amounts and the chosen currency alone. [auto]
14. Taxonomy 3 (invalid input): N/A — the chart takes no typed input; a deleted tag or a subscription with several tags is covered by scenarios. Taxonomy 4 (duplicates): tag names are unique ignoring capitals, so two same-named slices cannot occur; covered by a scenario. [auto]
15. Taxonomy 6 (persistence failure): a read failure shows a plain message, never zero or "Nothing to chart"; the chart writes nothing, so no save can fail. [auto]
16. Taxonomy 8 (offline and time): N/A — the chart uses no clock or date, only the loaded subscriptions, tags and income; with no connection the section's existing load-failure state applies and the chart shows the message above. [auto]

## Out of Scope

- The Left over slice and the note saying spend is over income (next slice)
- Converting currencies or a chart across currencies
- A control for choosing which currency the pie shows
- Charting by anything other than tag, or over past months
- Exporting or printing the chart
- Tag or income changes by the Overview assistant

## Deferred

- A choice of currency for the pie when there is no income: deferred until the owner asks, the fixed order is enough for now
- Clicking a slice to filter the list: deferred, the filter already exists on its own
