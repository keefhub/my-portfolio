# Change Or Delete A Subscription

```gherkin
Feature: Change or delete a subscription
  As the site owner
  I want to correct a subscription's details and remove one I have cancelled
  So that my Subscriptions list always matches what I really pay for

  Scenario: Owner changes a subscription's price and sees it after a reload
    Given the owner is signed in and the Subscriptions section lists "Netflix" at SGD 15.00 monthly
    When the owner opens "Netflix", changes the price to 18.50 and saves
    Then the owner should see "Netflix" at SGD 18.50 monthly
    And after reloading the page "Netflix" should still show SGD 18.50

  Scenario: Owner changes a monthly plan to a yearly plan
    Given the Subscriptions section lists "Spotify" at EUR 10.00 monthly renewing on day 5
    When the owner opens "Spotify", chooses the yearly period, sets the renewal to 5 March and saves
    Then the owner should see "Spotify" at EUR 10.00 yearly renewing on 5 March
    And "Spotify" should be listed only once

  Scenario: Owner saves a change that the server refuses
    Given the Subscriptions section lists "Netflix" at SGD 15.00 monthly
    When the owner opens "Netflix", clears the name and saves
    Then the owner should see a message that the name is required
    And the form should still hold what the owner typed
    And after reloading the page "Netflix" should still show SGD 15.00 monthly

  Scenario: Owner deletes a cancelled subscription after confirming
    Given the Subscriptions section lists "Old Magazine" and "Netflix"
    When the owner chooses to delete "Old Magazine" and confirms
    Then "Old Magazine" should no longer be listed
    And after reloading the page "Old Magazine" should still be gone
    And "Netflix" should still be listed

  Scenario: Owner cancels the delete confirmation
    Given the Subscriptions section lists "Old Magazine"
    When the owner chooses to delete "Old Magazine" and then cancels the confirmation
    Then "Old Magazine" should still be listed unchanged
    And after reloading the page "Old Magazine" should still be listed

  Scenario: Owner acts on a subscription already deleted in another tab
    Given the owner has the Subscriptions section open in two tabs listing "Old Magazine"
    And the owner has deleted "Old Magazine" in the first tab
    When the owner opens "Old Magazine" in the second tab and saves a change
    Then the owner should see a message that "Old Magazine" no longer exists
    And the list should refresh without "Old Magazine"

  Scenario: Someone other than the owner tries to change or delete a subscription
    Given a visitor or a different Google account is not the owner
    When they send a request to change or delete a subscription
    Then the request should be refused
    And no subscription should change or disappear
```

## Assumptions

1. This slice builds on the Subscriptions section, list and add form of `add-subscriptions`; the change form is that form opened on an existing subscription, with the same fields and the same rules (name, price, currency, period, renewal day), and a change does not move the subscription in the list. [auto]
2. The currency is one of SGD, USD, EUR, GBP, MYR, AUD or JPY, the period is monthly or yearly, the price is not negative, the name is not empty and the renewal day is a valid day; the server refuses anything else on a change as it does on an add, before saving. [human: intent §2.4, §5]
3. Changing the period to yearly asks for a renewal day and month; changing it to monthly asks for a day only, and the old month is dropped. [auto]
4. A refused change keeps the typed values in the form and leaves the stored subscription as it was. A change or delete that fails because the server cannot be reached shows a plain message, keeps the typed values and the listed subscription, and loses nothing. [auto]
5. A delete always asks for confirmation in the panel and is permanent. There is no undo, no inactive state and no saved versions. [human: intent §2.4, §5]
6. Deleting a subscription that is already gone, or changing one that is, answers "no longer exists" and the list reloads; it is not treated as a success. [auto]
7. Two subscriptions may share a name, as on an add, so a change that gives a subscription another one's name is allowed. [auto]
8. Only the owner's verified Google account may change or delete a subscription; any other request is refused before any database call. [human: intent §2.4, §5]
9. A change or delete touches no public page, feed, sitemap, Publish or Not live list, and nothing about it is sent to any outside service. [human: intent §5]
10. Two tabs editing the same subscription: the last save wins, with no merge or warning. [auto]
11. The change and delete controls work at 375 pixels wide with no sideways scrolling, in both themes, and the confirmation can be used with the keyboard alone. [human: intent §5]
12. Taxonomy sweep for the categories not covered above. Empty and zero: deleting the last subscription leaves the empty list that `add-subscriptions` already shows, so no new scenario. Boundaries: a price of 0 is allowed and the limits on name length and renewal day are the add form's, so a change meets the same boundaries with no scenario of its own. Navigation and interruption: leaving the form or closing the confirmation without saving changes nothing, as the cancelled-delete scenario shows, and a reload mid-edit drops unsaved typing. Offline and time: a change or delete reads no clock, and an unreachable server is covered by Assumption 4. [auto]

## Out of Scope

- Totals, next-renewal dates, the coming-up-soon mark and renewal reminders (later slices)
- Changing or deleting through the Overview assistant
- Marking a subscription paused, inactive or on trial
- A history of past prices or earlier versions of a subscription
- Deleting several subscriptions at once
- Exchange-rate conversion

## Deferred

None.
