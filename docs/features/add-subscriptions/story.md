# Add Subscriptions

```gherkin
Feature: Add subscriptions to a private list in the admin panel
  As the site owner
  I want a private Subscriptions section where I add each paid subscription with its price, currency, billing period and renewal day
  So that every subscription is in one place and still there the next time I open the panel

  Scenario: Owner opens Subscriptions before adding anything
    Given the owner is signed in to the admin panel
    And no subscription has been added
    When the owner opens "Subscriptions" from the menu
    Then the owner should see "No subscriptions yet"
    And the owner should see a way to add a subscription

  Scenario: Owner adds a monthly subscription and it survives a reload
    Given the owner is signed in to the admin panel
    When the owner adds a subscription named "Netflix" with price 15.90, currency "SGD", billing period "Monthly" and renewal day 14
    Then the list should show "Netflix" with "SGD 15.90", "Monthly" and renewal day 14
    And after the owner reloads the page the list should still show "Netflix" with the same details

  Scenario: Owner adds a yearly subscription on a phone in the dark theme
    Given the owner is signed in to the admin panel on a phone 375 pixels wide
    And the dark theme is on
    When the owner adds a subscription named "Domain" with price 120, currency "USD", billing period "Yearly" and renewal on 3 March
    Then the list should show "Domain" with "USD 120.00", "Yearly" and renewal on 3 March
    And the Subscriptions section should need no sideways scrolling

  Scenario Outline: Owner submits a subscription the server must refuse
    Given the owner is signed in to the admin panel
    When the owner adds a subscription with name "<name>", price "<price>", currency "<currency>", billing period "<period>" and renewal day "<day>"
    Then the owner should see a message saying what is wrong and how to fix it
    And no subscription should be added
    And the form should still hold everything the owner typed

    Examples:
      | name    | price | currency | period  | day |
      |         | 10    | SGD      | Monthly | 5   |
      | Spotify |       | SGD      | Monthly | 5   |
      | Spotify | -1    | SGD      | Monthly | 5   |
      | Spotify | 10    | CHF      | Monthly | 5   |
      | Spotify | 10    | SGD      | Weekly  | 5   |
      | Spotify | 10    | SGD      | Monthly | 32  |
      | Spotify | 10    | SGD      | Monthly | 0   |

  Scenario: Owner's subscription cannot be saved because the database is unreachable
    Given the owner is signed in to the admin panel
    And the database cannot be reached
    When the owner adds a subscription named "Netflix" with price 15.90, currency "SGD", billing period "Monthly" and renewal day 14
    Then the owner should see "The subscription could not be saved."
    And the form should still hold everything the owner typed
    And "Netflix" should not appear in the list

  Scenario: Someone other than the owner cannot see or read subscriptions
    Given the owner has saved a subscription named "Netflix"
    When a visitor who is not signed in, or a different Google account, tries to open the Subscriptions section or ask for the list of subscriptions
    Then they should be refused
    And they should not see "Netflix" or any other subscription detail

  Scenario: No public page or Publish screen shows a subscription
    Given the owner has saved a subscription named "Netflix"
    When anyone opens a public page, the blog list, the RSS feed or the sitemap
    Then none of them should contain "Netflix"
    And "Netflix" should not appear in the owner's list of changes not yet live
```

## Assumptions

1. The currency choices are SGD, USD, EUR, GBP, MYR, AUD and JPY, picked from a list; the billing period is Monthly or Yearly. [human: intent §2.4]
2. A monthly plan takes a renewal day from 1 to 31; a yearly plan takes a day and a month. A day that a month does not have is accepted here and handled by a later slice. [auto]
3. The price is a number with at most two decimals; zero is allowed and a missing or negative price is refused. [auto]
4. The name is trimmed and must be 1 to 100 characters. [auto]
5. Two subscriptions may share a name, because a person can hold two plans with one provider. Adding twice makes two entries. [auto]
6. The list is ordered by name, ignoring capitals, with the oldest first when names match; there is no manual reorder and no paging, since the owner has a few dozen at most. [auto]
7. The Subscriptions section has its own menu entry, with no count beside it. [auto]
8. A failed read of the list shows "The subscriptions could not be loaded." rather than the empty message. [auto]
9. A form left open when the owner reloads is lost; the owner retypes it. [auto]
10. Two tabs each add their own entries; a tab shows the other's entries after a reload. Nothing is overwritten, since this slice only adds. [auto]
11. Subscriptions are never published, searched, counted in the menu, shown in the Overview cards or sent to any outside service. [human: intent §3, §5]
12. The section works at 375 pixels with no sideways scrolling, in both themes, using only the site's colour tokens. [human: intent §5]
13. Offline & time: N/A — adding reads no clock and stores no date of its own; an unreachable server is the "database is unreachable" scenario. [auto]

## Out of Scope

- Changing or deleting a subscription
- Monthly totals per currency
- Next renewal date, the "coming up soon" mark and month-end handling
- Renewal reminders in the daily notification
- Adding a subscription through the Overview assistant
- Currency conversion, bank or email connections, paused or trial states, history of charges, and billing periods other than monthly and yearly

## Deferred

- Changing and deleting a subscription are in `change-and-delete-subscriptions`, so that a delete gets its own confirmation rule.
- Totals, renewal dates and reminders follow in their own slices, because each needs rows to exist first.
