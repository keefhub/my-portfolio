# Monthly Budget Pie

```gherkin
Feature: See one month's whole budget as a pie
  As the site owner
  I want to choose a month and see a pie of my subscriptions, each credit card, cash and what is left of my income
  So that I can tell for any month how much each source spent and how much of my income remained

  Scenario: Owner sees the pie for the current month with income set
    Given the owner is signed in and has opened the Subscriptions section
    And the monthly income is SGD 5000.00
    And the subscriptions cost SGD 100.00 a month
    And the card "Visa" in SGD has SGD 1200.00 recorded for the current month
    And cash has SGD 300.00 recorded for the current month
    When the monthly budget pie appears
    Then the pie should be set to the current month in Singapore
    And the pie should show a "Subscriptions" slice of SGD 100.00 with its share
    And the pie should show a "Visa" slice of SGD 1200.00 with its share
    And the pie should show a "Cash" slice of SGD 300.00 with its share
    And the pie should show a "Left over" slice of SGD 3400.00 with its share
    And the pie of subscriptions by tag should show what it showed before

  Scenario: Owner chooses a month in which nothing was recorded
    Given the owner has opened the Subscriptions section with the monthly income set
    And no amount is recorded for any card or for cash in "March 2026"
    When the owner chooses "March 2026" for the pie
    Then the pie should show only the "Subscriptions" slice and the "Left over" slice
    And each card and "Cash" should be listed as "Not recorded"

  Scenario: A card in another currency is named as not included
    Given the monthly income is SGD 5000.00
    And the card "Amex" is in USD and has USD 400.00 recorded for the chosen month
    When the pie appears
    Then the pie should have no slice for "Amex"
    And the section should say "Amex" is not included because it is not in SGD
    And no figure on the pie should add or convert USD to SGD

  Scenario: Spending in the month is more than the income
    Given the monthly income is SGD 1000.00
    And the subscriptions and the cards and cash together come to SGD 1400.00 in the chosen month
    When the pie appears
    Then the pie should have no "Left over" slice
    And the section should say "Spending is SGD 400.00 over your income"

  Scenario: Owner has not set an income
    Given no monthly income is set
    And the card "Visa" in SGD has SGD 200.00 recorded for the chosen month
    When the pie appears
    Then the pie should show the "Subscriptions", "Visa" and "Cash" slices with their amounts
    And the pie should have no "Left over" slice
    And the section should say "Income is not set"

  Scenario: The month's spending cannot be loaded
    Given the owner has opened the Subscriptions section
    And the recorded spending cannot be read
    When the monthly budget pie appears
    Then the owner should see a message that the spending could not be loaded
    And the pie should not be drawn with zero amounts

  Scenario: The pie fits a phone screen in both themes
    Given the owner has opened the Subscriptions section on a screen 375 pixels wide
    When the monthly budget pie appears in the light theme
    And the owner switches to the dark theme
    Then the pie, its month choice and its list of amounts should show in both themes
    And the page should not scroll sideways

  Scenario: Spending figures stay private
    Given the owner has cards and monthly amounts recorded
    When a visitor opens the public pages, the feed and the sitemap
    Then no card, amount or pie should appear on any of them
    And pressing Publish should list no card or amount as not live
```

## Assumptions

1. The pie has its own month choice. It opens on the current month in Singapore and does not follow the month chosen in the entry area. [human: intent §8]
2. Slices are drawn in this order: Subscriptions, each card in the order the cards were added, Cash, Left over. A source with nothing recorded, or with a total of 0, has no slice and is listed as "Not recorded"; there is no slice for subscriptions when none cost anything in the pie's currency. [auto: narrows intent §2.4] (one slice per card and one for Cash, narrowed only for undrawable zero slices)
3. With an income set, the pie's currency is the income's currency and each share is taken of the income, as in the existing pie of subscriptions by tag. [human: intent §2.4]
4. With no income set, the pie's currency is SGD, because cash is in SGD when no income is set, and each share is taken of the total spending. Cards and subscriptions in other currencies are named as not included, as in the existing tag pie. [auto]
5. Cash counts in the pie's currency. Cards and subscriptions in another currency are named as not included and are never added or converted. [human: intent §2.4, §5]
6. A yearly subscription counts as a twelfth of its price, and every month shows today's subscriptions, since no subscription history is kept. [human: intent §8]
7. When spending equals the income exactly, the Left over amount is 0, so there is no Left over slice, and no over-income message is shown. The message appears only when spending is more than the income. [auto]
8. The pie is worked out in the browser from the loaded subscriptions, income, cards and amounts, and redraws when any of them changes while the section is open. It stores nothing. [auto]
9. A spending amount that cannot be read shows a message and no pie, never a pie of zeros. A failure to read the income keeps the existing "could not be loaded" wording of the tag pie and shows no Left over slice. [auto]
10. Only the Subscriptions section shows this pie, in the Recharts chart style of the existing pie, loaded only when the section has something to draw. No public page loads it. [human: intent §4]
11. Sweep of the edge-case categories. Empty and zero state: scenarios 2 and 5. Boundaries: assumption 7 and the amount limits, which the entry slice enforces. Invalid input: N/A, the pie has no input but the month choice, which offers only months. Duplicates: N/A, a source appears once. State and lifecycle: a deleted card or a changed income is picked up on the next redraw (assumption 8). Persistence failure: scenario 6. Navigation: N/A, a reload returns to the current month and nothing needs saving. Offline and time: the current month is the Singapore month, and a month before or after it is a plain choice. Presentation: scenario 7, and a long card name wraps. Permissions: scenario 8 and the owner-only routes of the earlier slices. [auto]
12. The standing rule that lists the files allowed to import Recharts (the CLAUDE.md sentence and the importer list in `e2e/sprint-burndown.spec.ts`) is amended to allow this slice's new chart files, and the yearly-spending-bars slice refers to this amendment. [human: intent §4]
13. Cash amounts carry no stored currency, so if the income's currency changes later, recorded Cash is read in the new currency; this is accepted. [auto]

## Out of Scope

- The yearly bar chart (next slice)
- Changing the existing pie of subscriptions by tag, its filter or the monthly totals
- Splitting spending into categories, or listing transactions
- Converting or adding amounts of different currencies
- An income that differs by month
- Budget limits, alerts or reminders
- Managing cards or amounts from the Overview assistant

## Deferred

- None.
