# Set Monthly Income

```gherkin
Feature: Record my monthly income in the Subscriptions section
  As the site owner
  I want to record how much I earn each month and in which currency
  So that my subscription spending can later be compared with my income

  Scenario Outline: Owner sets the monthly income and it is still there after a reload
    Given the owner is signed in and has opened the Subscriptions section
    And no monthly income has been set
    When the owner sets the monthly income to "<amount>" in "<currency>" and saves it
    Then the owner should see the monthly income "<shown>"
    And after reloading the page the Subscriptions section should still show "<shown>"

    Examples:
      | amount        | currency | shown                  |
      | 4200          | SGD      | SGD 4,200.00           |
      | 1234.56       | JPY      | JPY 1,234.56           |
      | 0             | USD      | USD 0.00               |
      | 1000000000    | EUR      | EUR 1,000,000,000.00   |

  Scenario: Owner changes the income and the currency and the old amount is replaced
    Given the owner has set the monthly income to "4200" in "SGD"
    When the owner sets the monthly income to "3000" in "USD" and saves it
    Then the owner should see only the monthly income "USD 3,000.00"
    And after reloading the page the Subscriptions section should show "USD 3,000.00" and no other income

  Scenario: Owner opens the section before any income has been set
    Given the owner is signed in and no monthly income has been set
    When the owner opens the Subscriptions section
    Then the owner should see "Monthly income is not set"
    And the income form should be empty and ready to fill in

  Scenario Outline: Owner enters an income the server refuses
    Given the owner is signed in and has opened the Subscriptions section
    And the owner has set the monthly income to "4200" in "SGD"
    When the owner sets the monthly income to "<amount>" in "<currency>" and saves it
    Then the owner should see a message saying what is wrong with the income
    And what the owner typed should still be in the form
    And after reloading the page the Subscriptions section should still show "SGD 4,200.00"

    Examples:
      | amount        | currency | problem                    |
      | -5            | SGD      | negative                   |
      | abc           | SGD      | not a number               |
      |               | SGD      | empty                      |
      | 12.345        | SGD      | more than two decimals     |
      | 1000000000.01 | SGD      | above the largest income   |
      | 4200          | CHF      | currency not supported     |

  Scenario: A request to read or change the income from anyone but the owner is refused
    Given someone is not signed in, or is signed in with a Google account that is not the owner's
    When that person asks to read the monthly income, or to change it
    Then the request should be refused
    And no income should be read or stored

  Scenario: The income appears nowhere outside the Subscriptions section
    Given the owner has set the monthly income to "4200" in "SGD"
    When the owner looks at the public site, the feeds, the sitemap, Publish and its Not live list, global search, Ask, the menu counts and the Overview
    Then none of them should show the income, its currency or mention that an income exists
    And the income should not be sent to any outside service

  Scenario: Saving the income fails and nothing is lost
    Given the owner is signed in and has typed a monthly income of "5000" in "SGD"
    When the owner saves it and the database cannot be reached
    Then the owner should see "The income could not be saved."
    And "5000" and "SGD" should still be in the form
    And the previously saved income, if any, should be unchanged after a reload

  Scenario: The income form fits a phone screen in both themes
    Given the owner is signed in and has set a monthly income
    When the owner opens the Subscriptions section at 375 pixels wide in the light theme and again in the dark theme
    Then the income and its form should be fully visible with no sideways scrolling
```

## Assumptions

1. The income is one amount with one currency, kept as a single record for the whole month; setting it again replaces it, and no earlier amount is kept. [human: intent §2.4]
2. The currency is chosen from SGD, USD, EUR, GBP, MYR, AUD and JPY, the same list the subscriptions use. [human: intent §2.4]
3. The amount is a number from 0 to 1,000,000,000 with at most two decimals; 0 is accepted and means no income this month, while a negative number, a non-number, an empty amount, more than two decimals or a larger amount is refused. [auto]
4. There is no way to clear the income once set; the owner replaces it, and 0 is the way to say "none". Having no income stored only means it was never set. [auto]
5. The saved income is shown as the currency code and the amount with thousands separators and two decimals, such as "SGD 4,200.00", the way the monthly totals show amounts. [auto]
6. Before any income is set, the section shows "Monthly income is not set" next to an empty form. The pie chart that uses the income comes in a later slice. [auto]
7. The server is the source of truth for the rules in assumption 3; a refused save shows a message in the form and keeps what the owner typed. [auto]
8. The income is read and saved only through an owner-only route, and the owner check runs before any body, query or database call, as the other admin routes do. [human: intent §5]
9. The income is kept in a new private table in the owner's database, created by a migration and on first use; it is not published, keeps no saved versions, and is not part of Publish or the Not live list. [human: intent §4]
10. Two browser tabs saving different incomes at once end with whichever save reached the server last; the section does not warn about it. [auto]
11. Duplicates & collisions: N/A — there is only one income record and saving replaces it, so nothing can be a duplicate; two tabs saving at once is assumption 10. [auto]
12. State & lifecycle: N/A — the income has no states beyond "not set" and "set", no deleting and no history, so no action can find it in a conflicting state. [auto]
13. Offline & time: N/A — the income is a plain amount with no date and reads no clock; an unreachable server is the "Saving the income fails" scenario. [auto]

## Out of Scope

- Income history or a record for each month
- More than one income amount
- Converting the income to another currency
- The pie chart, the Left over slice and the over-budget note, which come in later slices
- A control to delete the income
- The Overview assistant setting or changing the income
- Showing the income in Publish, global search, Ask, the menu counts or the Overview
- Any link to a bank or other outside source of income

## Deferred

- Warning when two tabs hold different incomes — deferred until the owner reports losing an edit
