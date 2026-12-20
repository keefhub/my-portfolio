# A Published Post Needs A Tag

```gherkin
Feature: A published post needs at least one tag
  As the site owner
  I want a post to be refused as published unless it has a tag
  So that every post on the public blog is labelled and readers can find it by subject

  Scenario: Owner publishes a post that has a tag
    Given the owner is editing a post with the tag "react"
    When the owner sets the status to "Published" and saves
    Then the post should be saved as "Published"
    And the owner should see the post saved

  Scenario: Owner tries to publish a post that has no tags
    Given the owner is editing a post with no tags
    When the owner sets the status to "Published" and saves
    Then the owner should see "At least one tag is needed to publish a post."
    And the post should stay unpublished
    And everything the owner typed should still be in the editor

  Scenario: Owner saves a draft that has no tags
    Given the owner is editing a new post with no tags
    When the owner leaves the status as "Draft" and saves
    Then the draft should be saved
    And the owner should not see a tag message

  Scenario: Autosave keeps a fresh untagged draft
    Given the owner has started a new draft with a title and no tags
    When autosave runs
    Then the draft should be saved
    And the owner should not see a tag message

  Scenario: Owner publishes a post whose tags are only blanks
    Given the owner is editing a post whose Tags field holds only commas and spaces
    When the owner sets the status to "Published" and saves
    Then the owner should see "At least one tag is needed to publish a post."
    And the post should stay unpublished

  Scenario: Owner removes the last tag from a published post
    Given the owner is editing a post that is already "Published" with one tag
    When the owner clears the Tags field and saves
    Then the owner should see "At least one tag is needed to publish a post."
    And the saved post should keep its tag and stay "Published"

  Scenario: Assistant proposal would leave a published post with no tags
    Given a post is "Published" with one tag
    And the assistant proposes a change that clears the post's tags
    When the owner approves the change
    Then the owner should see "At least one tag is needed to publish a post."
    And the post should keep its saved tags
```

## Assumptions

1. A tag counts only if it has a visible character; entries that are blank after trimming do not count. [auto]
2. The refusal is made by the server for every save of a published post, so a changed or hand-made request is refused too, and the editor shows the server's message in the same place as other save problems. [auto]
3. A refused save changes nothing stored: the previous saved version stays, and no saved version is added. [auto]
4. Autosave applies the same rule: an untagged published post is not autosaved, and the editor shows the same message. Untagged drafts autosave as before. [auto]
5. Posts already published with no tags are left as they are, on the public blog and in the store. The rule applies only on their next save as published. [human: intent §2.4]
6. The assistant never publishes, so its proposals need no rule of their own; a proposal that would empty a published post's tags is refused when the owner approves it, by the same server rule. [auto]
7. Tag spelling and capital letters are not checked here; this story only requires that at least one tag exists. [auto]
8. Edge-case sweep closes: empty state, offline and time, and presentation and scale are N/A (no list, date or layout is added beyond one message line, which uses the editor's existing message style); a second tab saving the same post is N/A (one owner, and the last save wins as it does today); a failed save keeps the owner's input and shows the editor's usual save problem. [auto]
9. Nothing here changes the public blog, the feed or the sitemap; the public site changes only at Publish. [human: intent §2.4]

## Out of Scope

- Filtering the public blog by tag, and the tag choices on it (next slice)
- Tags on post cards and post pages becoming links
- Renaming, merging or managing tags across posts
- Filtering tags in the admin panel's Blog posts list
- Adding tags to posts already published without any
- Choosing the tag from a list of existing tags in the editor

## Deferred

- A warning in the Blog posts list for already published posts that have no tags — deferred until the owner asks; the next save already shows the message
