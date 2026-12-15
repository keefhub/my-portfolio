# Manage Spending Cards

```gherkin
Feature: Keep a list of my credit cards in the Subscriptions section
  As the site owner
  I want to add, rename and delete my credit cards, with cash always listed
  So that I can later record what each card and cash spent each month

  Scenario Outline: Owner adds a card and it is still there after a reload
    Given the owner is signed in and has opened the Subscriptions section
    And no card has been added, so the owner sees "Cash" listed with no delete control
    When the owner adds a card named "<name>" in "<currency>"
    Then the owner should see "<name>" with "<currency>" in the list of cards
    And "Cash" should still be listed with no delete control
    And after reloading the page the list should still show "<name>" with "<currency>"

    Examples:
      | name          | currency |
      | Everyday Visa | SGD      |
      | Travel Amex   | USD      |
      | Tokyo Card    | JPY      |

  Scenario: Owner renames a card and its currency stays the same
    Given the owner has a card named "Everyday Visa" in "SGD"
    When the owner renames it to "Groceries Visa"
    Then the owner should see "Groceries Visa" with "SGD" and no card named "Everyday Visa"
    And after reloading the page the list should show "Groceries Visa" with "SGD"

  Scenario Outline: Owner is asked before a card is deleted
    Given the owner has cards named "Everyday Visa" and "Travel Amex"
    When the owner chooses to delete "Everyday Visa"
    Then the owner should be asked to confirm deleting "Everyday Visa" and told its monthly amounts will be removed
    When the owner answers "<answer>"
    Then the list of cards should show "<remaining>"
    And after reloading the page the list should still show "<remaining>"

    Examples:
      | answer  | remaining                       |
      | confirm | Travel Amex                     |
      | cancel  | Everyday Visa and Travel Amex   |

  Scenario Outline: Owner enters a card the server refuses
    Given the owner has a card named "Everyday Visa" in "SGD"
    When the owner adds a card named "<name>" in "<currency>"
    Then the owner should see a message saying what is wrong with the card
    And what the owner typed should still be in the form
    And after reloading the page the list should show only "Everyday Visa" and "Cash"

    Examples:
      | name                | currency | problem                           |
      |                     | SGD      | empty name                        |
      | (spaces only)       | SGD      | blank name                        |
      | 61 characters long  | SGD      | name above 60 characters          |
      | everyday visa       | USD      | same name ignoring capitals       |
      | Travel Amex         | CHF      | currency not supported            |

  Scenario: A request to read or change the cards from anyone but the owner is refused
    Given someone is not signed in, or is signed in with a Google account that is not the owner's
    When that person asks to read the cards, or to add, rename or delete one
    Then the request should be refused
    And no card should be read, stored, changed or removed

  Scenario: The cards appear nowhere outside the Subscriptions section
    Given the owner has a card named "Everyday Visa" in "SGD"
    When the owner looks at the public site, the feeds, the sitemap, Publish and its Not live list, global search, Ask, the menu counts and the Overview
    Then none of them should show the card, its name or its currency or mention that cards exist
    And the card should not be sent to any outside service

  Scenario: Saving a card fails and nothing is lost
    Given the owner is signed in and has typed a card named "Travel Amex" in "USD"
    When the owner adds it and the database cannot be reached
    Then the owner should see "The card could not be saved."
    And "Travel Amex" and "USD" should still be in the form
    And the list of cards should be unchanged after a reload

  Scenario: The cards area fits a phone screen in both themes
    Given the owner has several cards, one with a name of 60 characters
    When the owner opens the Subscriptions section at 375 pixels wide in the light theme and again in the dark theme
    Then the whole cards area should be visible with no sideways scrolling
    And the long name should wrap or shorten without hiding its delete control
```

## Assumptions

1. A card has a name and a currency chosen from SGD, USD, EUR, GBP, MYR, AUD and JPY, the same list the subscriptions and the income use. [human: intent §2.4]
2. Cash is always listed as its own spending source, has no delete control and cannot be renamed, and a request to delete it is refused. It is not a card in the list the owner edits. [human: intent §2.4, §5]
3. A card name is trimmed, must be 1 to 60 characters, and must differ from every other card's name ignoring capitals; "Cash" is also refused as a card name so the two can never be confused. [auto]
4. The currency is chosen when the card is added and kept when it is renamed; changing it later is not offered, so recorded amounts never change meaning. [auto]
5. Cards are listed in the order they were added. [auto]
6. Deleting a card shows a confirmation that names the card and says its monthly amounts will be removed; only confirming deletes, and cancelling leaves the card and everything else unchanged. The monthly amounts themselves arrive in a later slice, so here the confirmation wording is shown even when none are recorded. [human: intent §2.4, §5]
7. The server is the source of truth for the rules in assumption 3; a refused save shows a message in the form and keeps what the owner typed. [auto]
8. Cards are read and changed only through an owner-only route, and the owner check runs before any body, query or database call, as the other admin routes do. [human: intent §5]
9. Cards are kept in a new private table in the owner's database, created by a migration and on first use; they are not published, keep no saved versions, are not part of Publish or the Not live list, and are sent to no outside service. [human: intent §4, §5]
10. Two browser tabs changing cards at once end with whichever change reached the server last; the section does not warn about it, and a card already deleted in the other tab answers as not found with a message. [auto]
11. Double-pressing Add or Confirm delete acts once: the card is added once, and a second delete of a gone card is shown as already removed. [auto]
12. Offline & time: N/A — a card has no date and reads no clock; an unreachable server is the "Saving a card fails" scenario. [auto]
13. State & lifecycle: N/A — a card has no states beyond existing or deleted; the amounts it later holds are covered by the next slice. [auto]
14. The new area changes nothing in the existing subscriptions, tags, tag filter, income, monthly totals or the tag pie, and adds no dependency, setting, outside service or scheduler. [human: intent §5]

## Out of Scope

- Recording monthly amounts for a card or for cash
- The monthly pie and the yearly bar chart
- Changing a card's currency after it is added
- Reordering cards
- Card numbers, issuers, limits, statements or any link to a bank or card provider
- The Overview assistant managing cards
- Showing cards in Publish, global search, Ask, the menu counts or the Overview

## Deferred

- Warning when two tabs hold different card lists — deferred until the owner reports losing an edit
- Changing a card's currency — deferred until the owner needs it, because it would reinterpret recorded amounts
