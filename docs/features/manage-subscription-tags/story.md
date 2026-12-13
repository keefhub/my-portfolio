# Manage Subscription Tags

```gherkin
Feature: Create, rename and delete subscription tags
  As the site owner
  I want to make a list of tags in the Subscriptions section
  So that I have names to group my subscriptions under

  Scenario: Owner creates a tag and finds it after a reload
    Given the owner is signed in and has no subscription tags
    And the tags area shows "No tags yet"
    When the owner adds a tag named "Work"
    Then the tags area should list "Work"
    And after the owner reloads the page the tags area should still list "Work"

  Scenario: Owner renames a tag and the new name survives a reload
    Given the owner has a tag named "Work"
    When the owner renames it to "Office"
    Then the tags area should list "Office" and not "Work"
    And after the owner reloads the page the tags area should still list "Office" and not "Work"

  Scenario: Owner deletes a tag after confirming and no subscription is lost
    Given the owner has a tag named "Work"
    And the owner has 3 subscriptions
    When the owner chooses to delete "Work" and confirms
    Then the tags area should no longer list "Work"
    And the Subscriptions list should still show the same 3 subscriptions
    And after the owner reloads the page "Work" should still be gone and the 3 subscriptions should still be listed

  Scenario: Owner backs out of deleting a tag
    Given the owner has a tag named "Work"
    When the owner chooses to delete "Work" and then cancels the confirmation
    Then the tags area should still list "Work"

  Scenario Outline: A tag name that cannot be used is refused and what was typed stays
    Given the owner has a tag named "Work"
    When the owner tries to save a tag named <name>
    Then the owner should see <message>
    And the typed name should still be in the box
    And the tags area should list only "Work"

    Examples:
      | name                                  | message                                      |
      | "   "                                 | "Give the tag a name."                       |
      | "A tag name of thirty-one characters" | "A tag name can be at most 30 characters."   |
      | "work"                                | "A tag with that name already exists."       |

  Scenario: A tag that cannot be saved leaves the list as it was
    Given the owner has a tag named "Work"
    And the database cannot be reached
    When the owner tries to add a tag named "Office"
    Then the owner should see a failure message
    And the typed name should still be in the box
    And the tags area should list only "Work"

  Scenario: A request that does not come from the owner is refused
    Given a visitor who is signed out, or signed in with a Google account that is not the owner's
    When that visitor asks the site to list, add, rename or delete a subscription tag
    Then the request should be refused
    And no subscription tag should be read or changed
    And no subscription tag should appear on any public page, feed or sitemap, in Publish or its Not live list, in global search, Ask, the menu counts or the Overview

  Scenario: The tags area fits a phone in both themes
    Given the owner has 12 tags, one of them with a 30-character name
    When the owner opens the Subscriptions section at 375 pixels wide, in the light theme and then in the dark theme
    Then every tag and its rename and delete controls should be reachable
    And the page should not scroll sideways
```

## Assumptions

1. A tag has a name only, with no colour; the name is trimmed and is 1 to 30 characters. [auto]
2. Two names that differ only in capitals are the same name; renaming a tag to a different-capitals spelling of its own name is allowed and the new spelling is kept. [auto]
3. Deleting a tag asks for the owner's confirmation first, as deleting a subscription does, and a delete is permanent. [auto]
4. The "tags area" sits inside the Subscriptions section and lists tags in alphabetical order ignoring capitals; there is no limit on how many tags there are beyond what the page can show. [auto]
5. Subscriptions cannot be given a tag in this slice, so a tag deleted here is never in use yet; the story still checks that no subscription is removed, and later slices cover tagging and the Untagged result. [auto]
6. If a save fails or the database cannot be reached, the owner sees the same kind of failure message the section already shows, the typed name stays in the box and the list is not changed; if the tags cannot be read, the area says so rather than showing "No tags yet". [auto]
7. Two tabs open at once each act on the tags as last loaded; a later save wins, as in the rest of the panel, and a tag already deleted in the other tab answers as not found. [auto]
8. Tags keep no saved versions and are not published, so nothing about them is in Publish or the Not live list. [auto]
9. Only the owner's verified Google account may read or change tags, and the request is refused before any database call. [human: intent §2.4, §5]
10. No new dependency, setting, outside service or scheduler is added; only new private tables in the owner's database, as the intent approves. [human: intent §4, §5]
11. Offline & time: N/A — a tag has a name only and no date, and nothing here reads a clock; a database that cannot be reached is the save-failure scenario. [auto]

## Out of Scope

- Giving a subscription a tag, or removing it
- Filtering the list by tag
- The monthly income and the pie chart
- Tag colours, and several tags on one subscription
- Managing tags from the Overview assistant

## Deferred

- Tagging subscriptions and the Untagged result — deferred to `tag-a-subscription`, which needs these tags to exist
- Reordering tags by hand — deferred, nothing in the intent asks for it
