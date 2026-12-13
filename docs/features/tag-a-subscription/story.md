# Tag A Subscription

```gherkin
Feature: Give a subscription a tag, or remove it
  As the site owner
  I want to put each subscription under one of my tags
  So that my subscriptions are grouped the way I think about them

  Scenario: Owner tags a subscription and sees the tag after a reload
    Given the owner is signed in and has a tag named "Work"
    And the owner has a subscription named "Notion" with no tag
    When the owner gives "Notion" the tag "Work"
    Then "Notion" should show the tag "Work" in the list
    And after the owner reloads the page "Notion" should still show the tag "Work"

  Scenario: Owner moves a subscription to another tag and it keeps only that one
    Given the owner has tags named "Work" and "Fun"
    And the owner has a subscription named "Notion" tagged "Work"
    When the owner gives "Notion" the tag "Fun"
    Then "Notion" should show the tag "Fun" and not "Work"
    And after the owner reloads the page "Notion" should still show only the tag "Fun"

  Scenario: Owner removes the tag from a subscription
    Given the owner has a subscription named "Notion" tagged "Work"
    When the owner removes the tag from "Notion"
    Then "Notion" should show "Untagged"
    And after the owner reloads the page "Notion" should still show "Untagged"
    And the tag "Work" should still be listed in the tags area

  Scenario: Deleting a tag that subscriptions use leaves them in the list as Untagged
    Given the owner has a tag named "Work"
    And the owner has 2 subscriptions tagged "Work" and 1 subscription tagged "Fun"
    When the owner deletes "Work" and confirms
    Then the Subscriptions list should still show all 3 subscriptions
    And the 2 subscriptions that had "Work" should show "Untagged"
    And the subscription tagged "Fun" should still show "Fun"
    And after the owner reloads the page the same should hold

  Scenario: Changing a subscription's details keeps its tag
    Given the owner has a subscription named "Notion" tagged "Work"
    When the owner changes the price of "Notion" and saves
    Then "Notion" should show the new price and still show the tag "Work"
    And after the owner reloads the page "Notion" should still show the tag "Work"

  Scenario: With no tags yet, the tag choice says so and nothing can be tagged
    Given the owner has a subscription named "Notion" and has made no tags
    When the owner opens the tag choice on "Notion"
    Then the choice should say there are no tags yet and point to the tags area
    And "Notion" should keep showing "Untagged"

  Scenario: A request that does not come from the owner is refused
    Given a visitor who is signed out, or signed in with a Google account that is not the owner's
    When that visitor asks the site to give a subscription a tag or to remove one
    Then the request should be refused
    And no subscription's tag should be read or changed
    And no subscription's tag should appear on any public page, feed or sitemap, in Publish or its Not live list, in global search, Ask, the menu counts or the Overview

  Scenario: The tag choice on each subscription fits a phone in both themes
    Given the owner has 12 subscriptions, some tagged, and a tag with a 30-character name
    When the owner opens the Subscriptions section at 375 pixels wide, in the light theme and then in the dark theme
    Then every subscription should show its tag or "Untagged" and its tag choice should be reachable
    And the page should not scroll sideways
```

## Assumptions

1. A subscription has at most one tag, chosen from the tags that exist; choosing another replaces the first, and a subscription with no tag shows "Untagged". [human: intent §2.4, §5]
2. Every subscription starts Untagged, including ones saved before tags existed, and a new subscription is added Untagged and tagged afterwards from its entry. [auto]
3. The tag is set from a choice on each subscription's entry in the list, listing the tags and an option to remove the tag; setting or clearing it is saved at once and is separate from editing the subscription's six values. [auto]
4. Editing a subscription, whether in the panel or through the Overview assistant, never changes its tag, and deleting a subscription removes its tag link without touching the tag. [auto]
5. If the chosen tag was deleted in another open tab, or the subscription is already gone, the save is refused with a failure message and the list shown is not changed until it is reloaded. [auto]
6. If a save fails or the database cannot be reached, the owner sees the same kind of failure message the section already shows and the subscription keeps the tag it had; if tags cannot be read, subscriptions are not shown as Untagged by guesswork and the area says the tags could not be loaded. [auto]
7. Only the owner's verified Google account may read or change a subscription's tag, and the request is refused before any database call. [human: intent §2.4, §5]
8. A tag's use is not limited in number: any number of subscriptions may share a tag. [auto]
9. Tag links keep no saved versions and are not published; no new dependency, setting, outside service or scheduler is added. [human: intent §4, §5]
10. Closing the edge-case categories not met by a scenario above: Boundaries and precision is N/A, because a subscription holds one tag or none and the tag's own length limit belongs to `manage-subscription-tags` (the 30-character name is only shown here). Invalid and malformed input is N/A beyond Assumption 5, because the owner picks from a list and cannot type a tag; a request naming an unknown tag or subscription is refused as in Assumption 5. Duplicates and collisions is N/A, because choosing the tag a subscription already has changes nothing. Navigation and interruption is N/A, because a tag choice is saved at once with no unsaved state to lose. Offline and time is N/A, because tagging has no clock-dependent behaviour and no offline mode. [auto]

## Out of Scope

- Creating, renaming or deleting tags (done in `manage-subscription-tags`)
- Filtering the list by a tag
- The monthly income and the pie chart
- Several tags on one subscription
- Tagging from the Overview assistant

## Deferred

- Showing the filter and the "Untagged" filter choice — deferred to `filter-subscriptions-by-tag`
- Using tags to group the spend in a chart — deferred to `subscription-spend-pie`
