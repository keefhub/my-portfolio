# Subscriptions Order, Toolbar And Yearly Chart In The Admin Panel

```gherkin
Feature: Subscriptions reads in order and the yearly chart is explored month by month
  As the site owner
  I want the Subscriptions section to show my subscriptions first and let me open one month of the yearly chart at a time
  So that I find the first subscription on the first phone screen and read each month's spending without hunting

  Scenario: Owner sees the toolbar, monthly totals and subscriptions before any chart, with no form open
    Given the owner has several subscriptions and some recorded spending
    When the owner opens the Subscriptions section
    Then the toolbar, the monthly totals and the subscriptions should appear in that order, above every chart
    And no create or edit form should be open on the page
    And every form that was on the page before should still be reachable from its own button

  Scenario: Owner sees the first subscription on the first phone screen
    Given the owner has at least one subscription
    And the owner is on a 390 px wide screen
    When the owner opens the Subscriptions section
    Then the first subscription should be visible without scrolling down

  Scenario: Owner scrolls the Subscriptions toolbar sideways on a phone
    Given the owner is on a 390 px wide screen
    When the owner opens the Subscriptions section
    Then the toolbar should be one row that scrolls sideways
    And every toolbar button should be reachable by touch and by keyboard
    And the page itself should stay 390 px wide and never scroll sideways, down to 375 px

  Scenario Outline: Owner opens the yearly chart on the right month
    Given the owner has recorded spending for <recorded months>
    And the current month is "<current month>"
    When the owner opens the yearly chart
    Then the chart should show "<opened month>" with its breakdown, total, income and left over

    Examples:
      | recorded months          | current month | opened month |
      | March, June and December | December      | December     |
      | March and June           | December      | June         |

  Scenario: Owner chooses another month on the yearly chart
    Given the owner is viewing the yearly chart on one month
    When the owner clicks, taps or presses an arrow key to move to another month
    Then the chart should show that month's breakdown, total, income and left over
    And nothing should be saved or changed in the owner's data

  Scenario: Owner chooses a month with nothing recorded
    Given no spending is recorded for "April"
    When the owner chooses "April" on the yearly chart
    Then the owner should see "Nothing recorded"
    And the owner should still be able to move to another month

  Scenario: Owner lists every month from the yearly chart
    Given the owner is viewing the yearly chart on one month
    When the owner chooses "Show all months"
    Then every month of the year should be listed with its figures
    And choosing a month from the list should show that month's breakdown

  Scenario: Subscription due soon is marked in the warning colour with its word and icon
    Given a subscription renews today or within the next 7 days
    When the owner opens the Subscriptions section in the light or the dark theme
    Then that subscription should show "Coming up soon" in the warning colour with an icon
    And the label should reach at least 4.5 : 1 contrast against its background
    And a subscription that renews later should show no such label
```

## Assumptions

1. The new order is: toolbar, monthly totals, subscriptions, then the charts (spend pie, monthly budget pie, yearly bars), then the cards and repayments areas; every chart and area keeps its content, only its place changes. [auto]
2. The create and edit forms of Subscriptions (subscription, income, spending amount, repayment, card, subscription tag) already open in a window from the previous slice, so this slice only checks that none is open on the page; it adds no window of its own. [auto]
3. The toolbar holds the buttons that exist today (for example Add subscription, tag filter, income, cards); none is added or dropped. [auto]
4. "Opens on the current month" uses the current Singapore month, and "latest month with figures" means the last month of the chosen year that has any recorded amount. [auto]
5. When the chosen year has no recorded amounts at all, the chart opens on the current month and says "Nothing recorded"; it never shows a zero total as if it were data. [auto]
6. A month's figures are the breakdown by subscriptions, each card and Cash, the total, the income and left over, all in the chart's one currency, using the figures the chart already works out; nothing is added across currencies. [auto]
7. Arrow keys move one month at a time between January and December and stop at the ends; left and up go earlier, right and down go later. [auto]
8. "Show all months" is a toggle that lists all twelve months with their totals; choosing a month from the list selects it. [auto]
9. "Coming up soon" keeps today's rule (renews today or within 7 days); only its colour, icon and weight change, using the warning status token from the earlier slice and the same colours as the Due this week label. [auto]
10. The year choice, the one-currency rule, the income line and the not-included notes of the chart behave as today. [auto]
11. A month that is selected is kept in the open page only and is not stored; reopening the section opens on the current month again. [auto]
12. Sweep of the remaining edge-case categories:
    - Invalid input: N/A — nothing is typed or saved by this slice; the month is chosen from fixed buttons, so no invalid value can be entered. [auto]
    - Duplicates: N/A — a month can be chosen again with no effect beyond showing the same figures; no data is created. [auto]
    - Persistence failure and unreadable figures: when the figures behind the chart cannot be read, the section keeps today's message for that case and the month choice shows no zero total as if it were data; this slice adds no new failure state and saves nothing that could fail. [auto]
    - Navigation: arrow keys act only while the month choice has focus; with a form window open they do not move the chart, and Escape and Close behave as in the window slice. Reopening the section opens on the current month again (assumption 11). [auto]
    - Multi-actor: N/A — the panel has one user, and the chart is worked out in the open page from data already loaded. [auto]
    - Boundaries: January and December stop the arrow keys (assumption 7); a section with no subscriptions shows its existing empty message and no first subscription is expected on the phone screen. [auto]

## Out of Scope

- Any change to what the Subscriptions section saves, stores or computes
- New charts, new toolbar buttons or new settings
- The task board, the Overview and the Knowledge base
- Word changes from the wording table (a later slice)
- Any change to the public site

## Deferred

None.
