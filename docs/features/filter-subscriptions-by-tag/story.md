# Filter Subscriptions By Tag

```gherkin
Feature: Show only the subscriptions that have one tag
  As the site owner, signed in to the admin panel
  I want to narrow the Subscriptions list to one tag
  So that I can look at one group of subscriptions at a time

  Scenario: Owner chooses a tag and sees only its subscriptions
    Given the owner has the tags "Work" and "Fun"
    And "Slack" and "Notion" are tagged "Work" and "Netflix" is tagged "Fun"
    When the owner chooses "Work" in the tag filter
    Then the owner should see "Slack" and "Notion"
    And the owner should not see "Netflix"
    And the owner should see "2 of 3 subscriptions"

  Scenario: Owner clears the filter and sees every subscription again
    Given the owner has chosen "Work" in the tag filter
    When the owner chooses "Clear filter"
    Then the owner should see "Slack", "Notion" and "Netflix"
    And every subscription should have the same name, price, currency, billing period, renewal day and tag as before

  Scenario: Owner chooses Untagged and sees the subscriptions with no tag
    Given "Spotify" has no tag and the other subscriptions are tagged
    When the owner chooses "Untagged" in the tag filter
    Then the owner should see only "Spotify"

  Scenario: Owner chooses a tag that no subscription has
    Given the owner has a tag "Travel" that no subscription has
    When the owner chooses "Travel" in the tag filter
    Then the owner should see "No subscriptions have this tag"
    And the owner should see "Clear filter"

  Scenario: Owner deletes the tag that the filter is showing
    Given the owner has chosen "Work" in the tag filter
    When the owner deletes the tag "Work" and confirms
    Then the filter should be cleared
    And the owner should see "Slack", "Notion" and "Netflix"
    And "Slack" and "Notion" should show as Untagged

  Scenario: Owner changes a subscription's tag while a filter is on
    Given the owner has chosen "Fun" in the tag filter
    When the owner changes the tag of "Netflix" to "Work"
    Then "Netflix" should leave the filtered list
    And the owner should see "No subscriptions have this tag"

  Scenario: The filter is lost on reload and nothing was changed
    Given the owner has chosen "Work" in the tag filter
    When the owner reloads the page
    Then the owner should see every subscription with no tag chosen in the filter
    And every subscription should have the same values and tag as before the filter
  Scenario: The filter fits a phone in both themes
    Given the owner has chosen "Work" in the tag filter
    When the owner views the Subscriptions section 375 pixels wide in the light theme and in the dark theme
    Then the tag filter and the "2 of 3 subscriptions" line should be fully visible with no sideways scrolling
    And the chosen tag should be shown by more than colour alone
```

## Assumptions

1. The filter is a single choice among the tags, "Untagged" and a clear option; two tags cannot be chosen at once. [auto]
2. The filter works on the subscriptions already loaded on screen and only hides rows; it never changes, moves or deletes a subscription, and nothing about it is stored. [human: intent §2.4]
3. A reload, or reopening the section, clears the filter. [auto]
4. The count line reads "N of M subscriptions" while a filter is on, and the monthly totals keep counting every subscription, not only the shown ones. [auto]
5. Deleting the tag being filtered clears the filter, and changing the tag of a subscription that is shown moves it out of the list at once, without needing a reload. [auto]
6. With no tags created, the filter offers only "Untagged" and a clear option, or is hidden; either is acceptable. [auto]
7. Tag names in the filter are listed in the order the tag area lists them, with "Untagged" last. [auto]
8. The filter works at 375 pixels wide with no sideways scrolling, in both themes, using only the tokens, and its state is announced to a screen reader and not shown by colour alone. [human: intent §5]
9. The filter reads the same owner-only data the section already shows; no tag, filter choice or count is published, searched, sent to Anthropic or shown outside the Subscriptions section. [human: intent §5]
10. A failure to load the tags leaves the full list visible with the message already shown for tags, and no filter choice is offered. [auto]
11. Two browser tabs each keep their own filter; a change made in one tab appears in the other on its next load. [auto]
12. Invalid input: N/A — the filter is chosen from a fixed list of the owner's tags, "Untagged" and clear; the owner types nothing, so there is no malformed value. [auto]
13. Duplicates: N/A — tag names are unique already (tag slice); a filter choice is one value and cannot collide with another. [auto]
14. Persistence failure: the filter saves nothing, so there is no save to fail; the only failure is the tags not loading, which is Assumption 10. [auto]
15. Offline & time: N/A — the filter reads no clock and stores no date; an unreachable server shows the message already shown for the list. [auto]

## Out of Scope

- Choosing several tags at once
- Saving the filter choice between visits
- Searching subscriptions by name or any other filter
- Filtering by currency, billing period or renewal date
- Sorting the filtered list another way
- Changing the monthly totals, the chart or the assistant

## Deferred

- A filter that survives a reload, needs an address or storage for something the owner can redo in one tap
