# Assistant Manages Subscriptions

```gherkin
Feature: Add, change or delete a subscription from the Overview chat
  As the site owner
  I want to type a plain instruction about a subscription into the Overview chat
  So that I can add, change or remove one after seeing the exact change, without opening the Subscriptions section

  Scenario: Owner adds a subscription from one instruction
    Given the owner is signed in and the Subscriptions section does not list "Netflix"
    When the owner types "Add Netflix, SGD 15.90 a month, renews on the 14th"
    Then the chat shows a proposed new subscription with the name "Netflix", the price 15.90, the currency "SGD", the billing period "Monthly" and the renewal day 14
    And no subscription has been added yet
    When the owner presses "Approve"
    Then "Netflix" appears in the Subscriptions section with exactly those values
    And the proposal card says it is saved

  Scenario: Owner changes a subscription and sees the old and new values
    Given the Subscriptions section lists "Netflix" at SGD 15.90 monthly
    When the owner types "Netflix is now 18.50"
    Then the chat shows the price as 15.90 before and 18.50 after
    And the name, currency, billing period and renewal day are shown as unchanged
    And the section still shows 15.90
    When the owner presses "Approve"
    Then the Subscriptions section shows "Netflix" at SGD 18.50 monthly

  Scenario: Owner rejects a proposed subscription change
    Given the chat shows a proposed new subscription "Netflix"
    When the owner presses "Reject"
    Then the Subscriptions section is exactly as it was
    And the proposal card says it was rejected

  Scenario: Owner deletes a named subscription after confirming
    Given the Subscriptions section lists "Old Magazine" and "Netflix"
    When the owner types "I cancelled Old Magazine, delete it"
    Then the chat shows a proposed deletion naming "Old Magazine" with its price, currency, billing period and renewal day
    And "Old Magazine" is still listed
    When the owner presses "Approve" and then confirms the deletion of "Old Magazine"
    Then "Old Magazine" is no longer listed in the Subscriptions section
    And "Netflix" is still listed

  Scenario: Owner cancels the confirmation of a deletion
    Given the chat shows a proposed deletion of "Old Magazine" and asks the owner to confirm
    When the owner cancels the confirmation
    Then "Old Magazine" is still listed unchanged
    And after the owner reloads the page "Old Magazine" is still listed

  Scenario: The instruction names no subscription or more than one
    Given the Subscriptions section lists "Netflix" and "Netflix Kids"
    When the owner types "Delete my Netflix"
    Then the chat asks which subscription is meant and lists "Netflix" and "Netflix Kids"
    And no proposal is shown and nothing is changed

  Scenario Outline: Owner gives a value a subscription cannot hold
    Given the owner is signed in
    When the owner types "<instruction>"
    Then the chat shows the proposal with the field marked and says in plain words what is wrong
    And "Approve" is not available until the value is valid
    And no subscription has been added

    Examples:
      | instruction                                |
      | Add Hulu, CHF 10 a month, renews on the 5th |
      | Add Hulu, SGD 10 weekly, renews on the 5th  |
      | Add Hulu, SGD -10 a month, renews on the 5th |
      | Add Hulu, SGD 10 a month, renews on the 40th |

  Scenario: Someone other than the owner cannot use the chat to reach subscriptions
    Given a visitor or a different Google account is not the owner
    When they send an instruction about a subscription to the assistant
    Then the request is refused before anything is read or sent
    And no subscription name or detail is returned
```

## Assumptions

1. This slice stands on the Subscriptions section and its save, change and delete from `add-subscriptions` and `change-and-delete-subscriptions`; an approved proposal is saved by the browser through that section's own owner-only save, so every rule of those slices (name 1 to 100 characters, price not negative with at most two decimals, the seven currencies, monthly or yearly, a valid renewal day, and for a yearly plan a day and month) applies unchanged. [human: intent §2.4]
2. The assistant proposes at most one subscription per instruction: add, change or delete. An instruction naming several subscriptions gets a plain message asking the owner to ask for one at a time. [auto]
3. A proposal is checked against those rules before it is shown. One that fails them is shown with the field marked, "Approve" is unavailable, and the owner fixes it by typing a follow-up. Nothing is guessed to fill a gap, and a missing currency or billing period is asked for rather than assumed. [auto]
4. A named subscription is matched ignoring capitals and surrounding spaces. An exact name match wins over a longer name that merely contains it; otherwise no match or several matches means the chat asks which one and proposes nothing. [auto]
5. A change shows the old and new value of every field, and a field the instruction did not mention is shown as unchanged and keeps its stored value. [human: intent §2.4]
6. A delete needs "Approve" and then a second confirmation naming the subscription; a cancelled confirmation keeps it. A subscription is never removed any other way. [human: intent §2.4, §5]
7. The server only reads: it reads the stored subscriptions to find the named one and show its old values, writes nothing and never saves, changes or deletes on its own. [human: intent §2.4, §5]
8. Only the owner's typed instruction goes to Anthropic, with the assistant's fixed instruction text, today's weekday and Singapore date and the tag names it already sends; no stored subscription, price or name from the list is sent. [human: intent §2.4, §5]
9. Taxonomy sweep. Empty and zero: an empty list is handled by the add scenario and the "no subscription named" reply. Boundaries and precision: the price, name and day limits are the section's own, no new limit, and a price is shown as the section shows it. Invalid input: the outline scenario and assumption 3. Duplicates: two subscriptions may share a name, as the section allows, so a name held twice is the "which one" reply; adding a name already listed is allowed and the card says an entry of that name exists. State conflicts: a subscription deleted in another tab before Approve gives the section's own "no longer exists" answer, and the card says the change could not be saved and saves nothing. Persistence failure and an unavailable answer service: `assistant-adds-task` settles the plain message and "nothing saved"; the same holds here. Navigation: the chat lives in the open page, so a reload loses an unapproved proposal and saves nothing. Offline and time: the only date read is today's Singapore date the assistant already carries, and renewal days are the section's own, no new rule. Presentation: the card is readable at 375 pixels wide in both themes, using only the site's colour tokens. Multi-actor: only the owner, checked before anything is read or sent (final scenario). [auto]
10. The assistant adds no table, route, setting, dependency, outside service or scheduler, uses the existing answer service and model, and nothing it proposes appears on any public page, feed or sitemap, in Publish or in the Not live list. [human: intent §3, §4, §5]

## Out of Scope

- Changing, adding or deleting several subscriptions from one instruction
- Saving, changing or deleting anything without the owner's Approve, or deleting without the separate confirmation
- Currency conversion, totals or renewal advice from the chat
- Reading subscriptions in Ask, global search, Publish or the Overview cards
- Pausing, trial or inactive states, and billing periods other than monthly and yearly

## Deferred

None.
